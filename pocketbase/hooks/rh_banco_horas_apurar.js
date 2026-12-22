// pocketbase/hooks/rh_banco_horas_apurar.js
// Apuração e RECONCILIAÇÃO IDEMPOTENTE de créditos/débitos automáticos do banco de horas.
// Regras (item 5 da evolução do sistema):
//  - Reexecutar a apuração NÃO duplica lançamentos e NÃO apaga o histórico;
//  - Lançamento automático inexistente para o dia -> é criado;
//  - Lançamento existente com o MESMO valor -> é mantido (nenhum novo registro);
//  - Lançamento existente com valor DIFERENTE -> é atualizado, com nota de auditoria
//    no motivo (valor anterior, data da reconciliação e responsável).
//
// ATENÇÃO À JSVM DO POCKETBASE: todas as funções/constantes vivem DENTRO dos callbacks
// (declarações de topo não são visíveis dentro dos callbacks em outra pool de VM).

routerAdd('POST', '/backend/v1/rh/banco-horas/apurar-dia', (e) => {
  const adminOrRh = e.auth
  if (!adminOrRh) {
    return e.json(401, { error: 'Não autorizado. Faça login primeiro.' })
  }

  const role = adminOrRh.getString('role')
  if (role !== 'admin' && role !== 'rh') {
    return e.json(403, { error: 'Acesso restrito ao RH/Administrador.' })
  }

  const body = e.requestInfo().body || {}
  const funcionarioId = body.funcionario
  const dataRef = body.data_referencia // YYYY-MM-DD
  const minutosCredito = Number(body.minutos_credito || 0)
  const minutosDebito = Number(body.minutos_debito || 0)
  const motivoCustom = body.motivo || ''

  if (!funcionarioId || !dataRef) {
    return e.json(400, { error: 'Parâmetros funcionario e data_referencia são obrigatórios.' })
  }

  const parts = dataRef.split('-')
  const ano = parseInt(parts[0], 10)
  const mes = parseInt(parts[1], 10)

  const colBanco = $app.findCollectionByNameOrId('banco_horas')

  // Lançamentos automáticos já existentes para este funcionário e data
  const existentes = $app.findRecordsByFilter(
    colBanco.id,
    "funcionario = '" +
      funcionarioId +
      "' && data_referencia ~ '" +
      dataRef +
      "' && motivo ~ 'Apuração automática'",
    '-created',
    50,
    0,
  )

  const encontrarExistente = (tipo) => {
    for (let i = 0; i < existentes.length; i++) {
      if (existentes[i].getString('tipo') === tipo) return existentes[i]
    }
    return null
  }

  const agoraISO = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const lancamentos = []

  const reconciliar = (tipo, minutos, motivoPadrao) => {
    if (minutos <= 0) return
    const existente = encontrarExistente(tipo)
    if (existente) {
      const minutosAtuais = existente.getInt('minutos')
      if (minutosAtuais !== minutos) {
        existente.set('minutos', minutos)
        existente.set(
          'motivo',
          motivoPadrao +
            ' [Reconciliado em ' +
            agoraISO +
            ' — valor anterior: ' +
            minutosAtuais +
            ' min; responsável: ' +
            (adminOrRh.getString('name') || adminOrRh.id) +
            ']',
        )
        $app.save(existente)
      }
      lancamentos.push(existente.id)
      return
    }

    const rec = new Record(colBanco)
    rec.set('funcionario', funcionarioId)
    rec.set('data_referencia', dataRef + ' 00:00:00.000Z')
    rec.set('tipo', tipo)
    rec.set('minutos', minutos)
    rec.set('motivo', motivoPadrao)
    rec.set('usuario_responsavel', adminOrRh.id)
    rec.set('competencia_ano', ano)
    rec.set('competencia_mes', mes)
    $app.save(rec)
    lancamentos.push(rec.id)
  }

  const motivoCredito =
    motivoCustom ||
    'Apuração automática de ponto (' +
      dataRef +
      '): crédito por horas trabalhadas após o horário previsto de saída.'
  const motivoDebito =
    motivoCustom ||
    'Apuração automática de ponto (' +
      dataRef +
      '): débito por atraso excedente à tolerância de 10 minutos.'

  reconciliar('credito', minutosCredito, motivoCredito)
  reconciliar('debito', minutosDebito, motivoDebito)

  return e.json(200, {
    success: true,
    message:
      'Apuração reconciliada de forma idempotente (sem duplicar nem excluir lançamentos do histórico).',
    lancamentos: lancamentos,
  })
})

// HOTFIX 07A — APURAÇÃO PERSISTIDA POR COMPETÊNCIA (revisada pela HOTFIX 08A.1).
// Contrato usado por gravarApuracao (src/services/apuracaoBancoHorasService.ts):
//   POST /backend/v1/rh/banco-horas/apurar-competencia
//   body: { funcionario, ano, mes, dias: [{ data_referencia, minutos_credito, minutos_debito }] }
//   resposta: { success, criados, atualizados, zerados, message }
// Semântica idempotente, atômica e sem exclusão de histórico:
//   - dia/tipo com minutos > 0  -> cria ou ATUALIZA o lançamento automático existente;
//   - lançamento automático que a nova apuração não cobre mais -> minutos zerados
//     (registro preservado com nota de auditoria; nunca deletado);
//   - pagamentos, compensações, ajustes manuais e estornos NUNCA são tocados
//     (o filtro restringe a tipo credito/debito com motivo 'Apuração automática');
//   - competência fechada (fechamentos_folha.status = 'fechado') é recusada antes
//     de qualquer gravação;
//   - gravação só em transação ($app.runInTransaction), com auditoria no motivo.
// HOTFIX 08/08A.1 — ELEGIBILIDADE E PROTEÇÕES VALIDADAS NO BACKEND (não confia no frontend):
//   - dia FUTURO no fuso de São Paulo é recusado (dias futuros não geram crédito/débito);
//   - dia ANTERIOR ao início oficial do Banco de Horas (empresa.data_inicio_banco_horas,
//     fallback 01/10/2026) é recusado (sem lançamentos fictícios antes do controle);
//   - JORNADA EM ANDAMENTO no dia corrente (antes do horário previsto de saída) é
//     recusada: o dia de hoje só pode ser apurado quando já encerrado;
//   - dia com marcações INCOMPLETAS (menos de 2 efetivadas, ou última não estritamente
//     após a primeira, via tratamentos_ponto + registros_horario) é recusado com 409.
// HOTFIX 08C — FALTA REAL É APURÁVEL (não é confundida com marcação incompleta):
//   o guard passa a CONSULTAR as ausências (coleção ausencias: data_inicio/data_fim,
//   categoria falta/atestado/abono... situacao informada/justificada/abonada) e as
//   férias do dia ANTES de bloquear:
//   - dia com AUSÊNCIA ou FÉRIAS registrada no servidor: o tratamento é respeitado —
//     os valores enviados (já zerados pelo motor com atestado/abono) são validados;
//     ausência NÃO abonada segue o débito que o motor oficialmente apurou;
//   - dia de trabalho elegível (dentro do início oficial e do individual, dia passado
//     já totalmente encerrado), SEM ausência e SEM marcações = FALTA REAL: o débito
//     integral enviado é gravado (não retorna mais 409);
//   - dia com marcações incompletas: MANTÉM o bloqueio 409, como na v0.0.87.
// Tudo inline no callback: a JSVM do PocketBase não expõe declarações de topo
// dentro dos callbacks (execução em pool de VM separada).
routerAdd('POST', '/backend/v1/rh/banco-horas/apurar-competencia', (e) => {
  const adminOrRh = e.auth
  if (!adminOrRh) {
    return e.json(401, { error: 'Não autorizado. Faça login primeiro.' })
  }

  const role = adminOrRh.getString('role')
  if (role !== 'admin' && role !== 'rh') {
    return e.json(403, { error: 'Acesso restrito ao RH/Administrador.' })
  }

  const body = e.requestInfo().body || {}
  const funcionarioId = String(body.funcionario || '')
  const ano = Number(body.ano)
  const mes = Number(body.mes)
  const dias = body.dias

  if (!funcionarioId || !/^[A-Za-z0-9]+$/.test(funcionarioId)) {
    return e.json(400, {
      error: 'Parâmetro funcionario é obrigatório e deve ser um identificador válido.',
    })
  }
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return e.json(400, { error: 'Parâmetro ano é obrigatório (número entre 2000 e 2100).' })
  }
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
    return e.json(400, { error: 'Parâmetro mes é obrigatório (número entre 1 e 12).' })
  }
  // dias pode vir vazio (funcionário sem divergências na prévia): nesse caso a
  // apuração apenas zera os lançamentos automáticos órfãos da competência.
  if (dias !== undefined && dias !== null && !Array.isArray(dias)) {
    return e.json(400, { error: 'Parâmetro dias deve ser uma lista de apurações diárias.' })
  }
  if (!dias) {
    dias = []
  }
  if (dias.length > 31) {
    return e.json(400, { error: 'A lista de dias excede os 31 dias possíveis da competência.' })
  }

  // Funcionário deve existir
  try {
    $app.findRecordById('funcionarios', funcionarioId)
  } catch (_) {
    return e.json(400, { error: 'Funcionário não encontrado.' })
  }

  // Guard: competência fechada não pode ser reapurada
  const fechados = $app.findRecordsByFilter(
    'fechamentos_folha',
    'competencia_ano = ' + ano + ' && competencia_mes = ' + mes + " && status = 'fechado'",
    '',
    1,
    0,
  )
  if (fechados.length > 0) {
    return e.json(409, {
      error:
        'A competência ' +
        (mes < 10 ? '0' + mes : mes) +
        '/' +
        ano +
        ' está FECHADA. Não é possível gravar a apuração do banco de horas.',
    })
  }

  // Validação de consistência dos dias recebidos (não confia cegamente no frontend)
  const prefixo = String(ano) + '-' + (mes < 10 ? '0' + mes : String(mes))
  const alvoPorData = {}
  for (let i = 0; i < dias.length; i++) {
    const item = dias[i] || {}
    const dataRef = String(item.data_referencia || '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataRef)) {
      return e.json(400, {
        error: 'Dia inválido: data_referencia deve estar no formato AAAA-MM-DD.',
      })
    }
    if (dataRef.indexOf(prefixo) !== 0) {
      return e.json(400, {
        error: 'Dia ' + dataRef + ' não pertence à competência ' + prefixo + '.',
      })
    }
    if (alvoPorData[dataRef]) {
      return e.json(400, { error: 'Dia duplicado na requisição: ' + dataRef + '.' })
    }
    const minutosCredito = Number(item.minutos_credito || 0)
    const minutosDebito = Number(item.minutos_debito || 0)
    if (!Number.isInteger(minutosCredito) || minutosCredito < 0 || minutosCredito > 1440) {
      return e.json(400, {
        error: 'Dia ' + dataRef + ': minutos_credito deve ser um inteiro entre 0 e 1440.',
      })
    }
    if (!Number.isInteger(minutosDebito) || minutosDebito < 0 || minutosDebito > 1440) {
      return e.json(400, {
        error: 'Dia ' + dataRef + ': minutos_debito deve ser um inteiro entre 0 e 1440.',
      })
    }
    alvoPorData[dataRef] = { credito: minutosCredito, debito: minutosDebito }
  }

  const colBanco = $app.findCollectionByNameOrId('banco_horas')
  const agoraISO = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const respNome = adminOrRh.getString('name') || adminOrRh.id

  // ---- HOTFIX 08A.1: auxiliares de elegibilidade — inline no callback (JSVM) ----

  // Hoje no fuso de São Paulo (Brasil sem horário de verão desde 2019: UTC-3).
  const hojeSPISO = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
  const hojeSP = hojeSPISO()

  // Hora corrente em SP (minutos desde meia-noite), para detectar jornada em andamento.
  const agoraSPMinutos = (() => {
    const iso = new Date(Date.now() - 3 * 3600 * 1000).toISOString()
    const hh = parseInt(iso.slice(11, 13), 10)
    const mm = parseInt(iso.slice(14, 16), 10)
    return hh * 60 + mm
  })()

  // Início oficial do Banco de Horas: campo da empresa com fallback 01/10/2026.
  let inicioBH = '2026-10-01'
  try {
    const empresas = $app.findRecordsByFilter('empresa', 'id != ""', '-created', 1, 0)
    if (empresas.length > 0) {
      const v = empresas[0].getString('data_inicio_banco_horas')
      if (/^\d{4}-\d{2}-\d{2}/.test(v)) inicioBH = v.slice(0, 10)
    }
  } catch (_) {
    // sem registro de empresa: usa o padrão oficial
  }

  // HOTFIX 08 — elegibilidade no backend: dias futuros e anteriores ao início
  // oficial do Banco de Horas são recusados antes de qualquer gravação.
  for (let i = 0; i < dias.length; i++) {
    const dataRef = String((dias[i] || {}).data_referencia || '')
    if (dataRef > hojeSP) {
      return e.json(400, {
        error:
          'Dia ' +
          dataRef +
          ' é FUTURO e não pode ser apurado (dias futuros não geram crédito nem débito).',
      })
    }
    if (dataRef < inicioBH) {
      return e.json(400, {
        error:
          'Dia ' +
          dataRef +
          ' é anterior ao início oficial do Banco de Horas (' +
          inicioBH +
          ') e não pode ser apurado.',
      })
    }
  }

  // HOTFIX 08A.1 — proteções do dia CORRENTE (jornada em andamento e marcações
  // incompletas pendentes de conferência). Dias passados já têm jornada encerrada.
  // Jornada do dia: horário previsto de saída a partir da grade semanal VIGENTE
  // na data apurada (histórico_jornadas por data -> jornadas.grade_semanal),
  // replicado do motor do frontend (getHorarioDiaJornada).
  // HOTFIX 09B — correções de vigência:
  //   1. data_fim do vínculo é INCLUSIVO (réplica do motor, calculoHoras.ts
  //      ~952: dataStr <= fim) — o dia de encerramento da vigência antiga
  //      (ex.: 15/12/2026) ainda usa a jornada antiga;
  //   2. grade_semanal é um OBJETO indexado por sigla ("dom".."sab"), como
  //      gravado pelo JornadaModal, e não um array — o parse anterior nunca
  //      encontrava o dia e desativava os guards de jornada em andamento e
  //      marcação incompleta;
  //   3. dia da grade sem saida prevista parseável: saidaPrevistaMin = 0 é
  //      tratado como JORNADA CONCLUÍDA nas horas >= 24 (inócuo) — a proteção
  //      cai para o guard de marcações incompletas/falta real (contrato 08A.1).
  const jornadaDoDiaNoServidor = (dataRef) => {
    const siglas = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab']
    const dataDia = new Date(dataRef + 'T12:00:00.000Z')
    const dow = dataDia.getUTCDay()
    const siglaHoje = siglas[dow]

    let jornadaId = ''
    try {
      const vinculos = $app.findRecordsByFilter(
        'historico_jornadas',
        "funcionario = '" +
          funcionarioId +
          "' && data_inicio <= '" +
          dataRef +
          " 00:00:00.000Z' && (data_fim = '' || data_fim = null || data_fim >= '" +
          dataRef +
          " 00:00:00.000Z')",
        '-data_inicio',
        1,
        0,
      )
      if (vinculos.length > 0) jornadaId = vinculos[0].getString('jornada') || ''
    } catch (_) {
      jornadaId = ''
    }
    if (!jornadaId) {
      try {
        const f = $app.findRecordById('funcionarios', funcionarioId)
        jornadaId = f.getString('jornada_atual') || ''
      } catch (_) {
        jornadaId = ''
      }
    }
    if (!jornadaId) return { diaElegivel: false, saidaPrevistaMin: 0, encontrada: false }

    let jornada
    try {
      jornada = $app.findRecordById('jornadas', jornadaId)
    } catch (_) {
      return { diaElegivel: false, saidaPrevistaMin: 0, encontrada: false }
    }

    // grade_semanal: objeto { "dom": {...}, "seg": {...}, ... } — formato real
    // gravado pelo cadastro de jornadas (JornadaModal); aceita também um array
    // legado com item.dia/dia_semana por retrocompatibilidade.
    const gradeTxt = jornada.getString('grade_semanal') || '{}'
    let grade = {}
    try {
      const parsed = JSON.parse(gradeTxt)
      if (Array.isArray(parsed)) {
        // formato legado: converte para objeto indexado pela sigla do item
        for (let g = 0; g < parsed.length; g++) {
          const item = parsed[g]
          const siglaItem = item && (item.dia || item.dia_semana)
          if (siglaItem) grade[siglaItem] = item
        }
      } else if (parsed && typeof parsed === 'object') {
        grade = parsed
      }
    } catch (_) {
      grade = {}
    }

    const diaGrade = grade[siglaHoje] || null
    if (!diaGrade) return { diaElegivel: false, saidaPrevistaMin: 0, encontrada: true }

    const diaTrabalho = diaGrade.ativo === true || diaGrade.trabalha === true
    if (!diaTrabalho) return { diaElegivel: false, saidaPrevistaMin: 0, encontrada: true }

    const horaSaida = String(diaGrade.hora_saida || '')
    const mSaida = /^(\d{1,2}):(\d{2})/.exec(horaSaida)
    let saidaPrevistaMin = 0
    if (mSaida) {
      saidaPrevistaMin = parseInt(mSaida[1], 10) * 60 + parseInt(mSaida[2], 10)
    } else {
      // Sem hora de saída parseável: replica getHorarioDiaJornada — duração
      // gravada do dia (duracao_min) a partir da entrada, se houver.
      const duracao = Number(diaGrade.duracao_min || 0)
      const horaEntrada = String(diaGrade.hora_entrada || '')
      const mEntrada = /^(\d{1,2}):(\d{2})/.exec(horaEntrada)
      if (mEntrada && duracao > 0) {
        saidaPrevistaMin = parseInt(mEntrada[1], 10) * 60 + parseInt(mEntrada[2], 10) + duracao
      }
    }
    return { diaElegivel: true, saidaPrevistaMin: saidaPrevistaMin, encontrada: true }
  }

  // Dia corrente só é apurável quando a jornada prevista já encerrou
  // (réplica da guarda temporal do motor: jornadaDoDiaConcluida).
  const jornadaDiaHojeConcluida = (dataRef, saidaPrevistaMin) => {
    if (dataRef < hojeSP) return true
    if (dataRef > hojeSP) return false
    return agoraSPMinutos >= saidaPrevistaMin
  }

  // Marcações do dia: originais (registros_horario, data_utc) efetivadas pelos
  // tratamentos (tratamentos_ponto: anulação/correção), replicado do frontend.
  // HOTFIX 08C — retorna { total, valida }: total > 0 distingue a FALTA REAL
  // (zero marcações) da marcação incompleta, e valida = jornada de 2 batidas
  // fechada (última estritamente após a primeira).
  const temMarcacoesNoDia = (dataRef) => {
    let registros = []
    try {
      registros = $app.findRecordsByFilter(
        'registros_horario',
        "funcionario = '" + funcionarioId + "' && data_utc ~ '" + dataRef + "'",
        'timestamp_utc',
        100,
        0,
      )
    } catch (_) {
      registros = []
    }

    // Índice de anulações por registro (tratamentos tipo 'anulacao')
    const anulados = {}
    try {
      const tratamentos = $app.findRecordsByFilter(
        'tratamentos_ponto',
        "funcionario = '" +
          funcionarioId +
          "' && data_registro = '" +
          dataRef +
          "' && tipo = 'anulacao'",
        '-created',
        100,
        0,
      )
      for (let t = 0; t < tratamentos.length; t++) {
        const regId = tratamentos[t].getString('registro') || ''
        if (regId) anulados[regId] = true
      }
    } catch (_) {
      // sem tratamentos: usa só os registros originais
    }

    // Conta marcações efetivas do dia (entrada/intervalo/saída), com anulações
    // de tratamentos_ponto descontadas, replicando o motor do frontend.
    const marcas = []
    for (let r = 0; r < registros.length; r++) {
      if (anulados[registros[r].id]) continue
      const hora = String(registros[r].getString('hora_utc') || '')
      if (/^\d{1,2}:\d{2}/.test(hora)) marcas.push(hora)
    }
    if (marcas.length < 2) return { total: marcas.length, valida: false }
    marcas.sort()
    const ultima = marcas[marcas.length - 1]
    const mUlt = /^(\d{1,2}):(\d{2})/.exec(ultima)
    const mPri = /^(\d{1,2}):(\d{2})/.exec(marcas[0])
    if (!mUlt || !mPri) return { total: marcas.length, valida: false }
    const minUlt = parseInt(mUlt[1], 10) * 60 + parseInt(mUlt[2], 10)
    const minPri = parseInt(mPri[1], 10) * 60 + parseInt(mPri[2], 10)
    // Exige ao menos 2 marcações (entrada + saída) e saída estritamente após a entrada.
    return { total: marcas.length, valida: minUlt > minPri }
  }

  // HOTFIX 08C — consulta as ausências do funcionário que COBRAM a data
  // (data_inicio <= dia <= data_fim, sem data_fim = ausência de dia único),
  // replicando dataCobertaPorAusencia do frontend. Retorna descrição do
  // tratamento registrado (situacao/categoria) para auditoria na mensagem.
  const ausenciaQueCobreODia = (dataRef) => {
    try {
      const ausencias = $app.findRecordsByFilter(
        'ausencias',
        "funcionario = '" +
          funcionarioId +
          "' && data_inicio <= '" +
          dataRef +
          " 23:59:59.000Z' && (data_fim = '' || data_fim = null || data_fim >= '" +
          dataRef +
          " 00:00:00.000Z')",
        '-created',
        10,
        0,
      )
      if (ausencias.length === 0) return null
      const a = ausencias[0]
      const situacao = a.getString('situacao') || ''
      const categoria = a.getString('categoria') || ''
      return { situacao: situacao, categoria: categoria }
    } catch (_) {
      // Coleção/consulta indisponível: NÃO trata como ausência (comportamento
      // conservador — o motor do frontend é quem define o débito enviado).
      return null
    }
  }

  // HOTFIX 08C — férias (não canceladas) também cobrem o dia: nenhum débito
  // indevido durante o gozo, réplica de dataCobertaPorFerias do frontend.
  const feriasQueCobremODia = (dataRef) => {
    try {
      const ferias = $app.findRecordsByFilter(
        'ferias',
        "funcionario = '" +
          funcionarioId +
          "' && status != 'cancelada' && data_inicio <= '" +
          dataRef +
          " 23:59:59.000Z' && data_fim >= '" +
          dataRef +
          " 00:00:00.000Z'",
        '-created',
        5,
        0,
      )
      return ferias.length > 0
    } catch (_) {
      return false
    }
  }

  for (let i = 0; i < dias.length; i++) {
    const itemDia = dias[i] || {}
    const dataRef = String(itemDia.data_referencia || '')
    const temMovimento =
      Number(itemDia.minutos_credito || 0) > 0 || Number(itemDia.minutos_debito || 0) > 0
    if (!temMovimento) continue // dia sem saldo: nada a proteger na gravação

    // a) dia corrente com jornada ainda em andamento: recusa gravação definitiva
    const infoJornada = jornadaDoDiaNoServidor(dataRef)
    if (infoJornada.encontrada && infoJornada.diaElegivel) {
      if (!jornadaDiaHojeConcluida(dataRef, infoJornada.saidaPrevistaMin)) {
        return e.json(409, {
          error:
            'Dia ' +
            dataRef +
            ' tem jornada EM ANDAMENTO (saída prevista ainda não alcançada). ' +
            'A gravação definitiva do banco de horas aguarda o encerramento da jornada.',
        })
      }
      // b) HOTFIX 08C — ausência/atestado/abono ou férias registrados no servidor:
      //    o TRATAMENTO registrado é respeitado. O motor do frontend (construirEspelhoMensal
      //    com ausenciasMes/feriasMes) já zera o débito com atestado/abono/férias e mantém
      //    o débito da falta não abonada; aqui validamos apenas que a ausência existe.
      //    Nenhum bloqueio: valores zerados gravam zero (no-op) e o débito da falta
      //    não abonada segue normal.
      const ausencia = ausenciaQueCobreODia(dataRef)
      if (ausencia || feriasQueCobremODia(dataRef)) {
        continue // tratado pela ausência/férias — valores enviados são válidos
      }
      // c) marcações do dia: 0 = FALTA REAL (débito integral permitido); >0 sem
      //    jornada de 2 batidas fechada = MARCAÇÃO INCOMPLETA (mantém bloqueio 409).
      const marcs = temMarcacoesNoDia(dataRef)
      if (marcs.total > 0 && !marcs.valida) {
        return e.json(409, {
          error:
            'Dia ' +
            dataRef +
            ' possui marcações INCOMPLETAS (sem saída registrada), pendentes de conferência. ' +
            'Resolva a pendência no espelho de ponto antes de gravar a apuração.',
        })
      }
      // Falta real: dia elegível, jornada já encerrada, sem ausência e sem
      // nenhuma marcação — o débito integral enviado é gravado.
    }
  }

  let criados = 0
  let atualizados = 0
  let zerados = 0
  const lancamentos = []

  $app.runInTransaction((txApp) => {
    const buscarAutomatico = (tipo, dataRef) => {
      const encontrados = txApp.findRecordsByFilter(
        colBanco.id,
        "funcionario = '" +
          funcionarioId +
          "' && tipo = '" +
          tipo +
          "' && data_referencia ~ '" +
          dataRef +
          "' && motivo ~ 'Apuração automática'",
        '-created',
        1,
        0,
      )
      return encontrados.length > 0 ? encontrados[0] : null
    }

    const criarAutomatico = (tipo, dataRef, minutos) => {
      const rec = new Record(colBanco)
      rec.set('funcionario', funcionarioId)
      rec.set('data_referencia', dataRef + ' 00:00:00.000Z')
      rec.set('tipo', tipo)
      rec.set('minutos', minutos)
      rec.set(
        'motivo',
        'Apuração automática de ponto (' +
          dataRef +
          '): ' +
          (tipo === 'credito'
            ? 'crédito por horas trabalhadas após o horário previsto de saída.'
            : 'débito por atraso ou falta de marcação, excedente à tolerância.'),
      )
      rec.set('usuario_responsavel', adminOrRh.id)
      rec.set('competencia_ano', ano)
      rec.set('competencia_mes', mes)
      txApp.save(rec)
      lancamentos.push(rec.id)
      criados++
    }

    const atualizarAutomatico = (rec, tipo, dataRef, minutos) => {
      const minutosAnteriores = rec.getInt('minutos')
      rec.set('minutos', minutos)
      rec.set(
        'motivo',
        rec.getString('motivo') +
          ' [Reconciliado em ' +
          agoraISO +
          ' — valor anterior: ' +
          minutosAnteriores +
          ' min; responsável: ' +
          respNome +
          ']',
      )
      txApp.save(rec)
      lancamentos.push(rec.id)
      atualizados++
    }

    const zerarAutomatico = (rec) => {
      const minutosAnteriores = rec.getInt('minutos')
      if (minutosAnteriores === 0) return
      rec.set('minutos', 0)
      rec.set(
        'motivo',
        rec.getString('motivo') +
          ' [Zerado em ' +
          agoraISO +
          ' — reapuração da competência não indicou mais saldo para este dia; valor anterior: ' +
          minutosAnteriores +
          ' min; responsável: ' +
          respNome +
          ']',
      )
      txApp.save(rec)
      zerados++
    }

    // 1) Reconcilia cada dia informado (credito e debito)
    const datas = Object.keys(alvoPorData)
    for (let i = 0; i < datas.length; i++) {
      const dataRef = datas[i]
      const tipos = ['credito', 'debito']
      for (let t = 0; t < tipos.length; t++) {
        const tipo = tipos[t]
        const minutos = alvoPorData[dataRef][tipo === 'credito' ? 'credito' : 'debito']
        const existente = buscarAutomatico(tipo, dataRef)
        if (minutos > 0) {
          if (existente) {
            if (existente.getInt('minutos') !== minutos) {
              atualizarAutomatico(existente, tipo, dataRef, minutos)
            } else {
              lancamentos.push(existente.id)
            }
          } else {
            criarAutomatico(tipo, dataRef, minutos)
          }
        } else if (existente) {
          // dia informado sem saldo deste tipo: zera o lançamento automático órfão
          zerarAutomatico(existente)
          lancamentos.push(existente.id)
        }
      }
    }

    // 2) Zera lançamentos automáticos da competência que a nova apuração não cobre mais
    //    (dias que saíram da apuração ou ficaram pendentes). Sem exclusão: histórico preservado.
    const automaticosCompetencia = txApp.findRecordsByFilter(
      colBanco.id,
      "funcionario = '" +
        funcionarioId +
        "' && competencia_ano = " +
        ano +
        ' && competencia_mes = ' +
        mes +
        " && (tipo = 'credito' || tipo = 'debito') && motivo ~ 'Apuração automática'",
      '-created',
      500,
      0,
    )
    for (let i = 0; i < automaticosCompetencia.length; i++) {
      const rec = automaticosCompetencia[i]
      const dataRec = rec.getString('data_referencia').slice(0, 10)
      if (alvoPorData[dataRec]) continue // já tratado acima
      zerarAutomatico(rec)
      lancamentos.push(rec.id)
    }
  })

  return e.json(200, {
    success: true,
    criados: criados,
    atualizados: atualizados,
    zerados: zerados,
    lancamentos: lancamentos,
    message:
      'Apuração da competência gravada de forma atômica e idempotente (lançamentos automáticos reconciliados; pagamentos, compensações, ajustes e estornos preservados).',
  })
})
