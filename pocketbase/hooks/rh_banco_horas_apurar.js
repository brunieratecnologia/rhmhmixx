// pocketbase/hooks/rh_banco_horas_apurar.js
// Apuração e RECONCILIAÇÃO IDEMPOTENTE de créditos/débitos automáticos do banco de horas.
// Regras (item 5 da evolução do sistema):
//  - Reexecutar a apuração NÃO duplica lançamentos e NÃO apaga o histórico;
//  - Lançamento automático inexistente para o dia -> é criado;
//  - Lançamento existente com o MESMO valor -> é mantido (nenhum novo registro);
//  - Lançamento existente com valor DIFERENTE -> é atualizado, com nota de auditoria
//    no motivo (valor anterior, data da reconciliação e responsável).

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

// HOTFIX 07A — APURAÇÃO PERSISTIDA POR COMPETÊNCIA.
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
//     de qualquer gravação.
// O servidor não recalcula o espelho (motor vive no frontend); em compensação,
// valida a consistência mínima de cada dia recebido (data dentro da competência,
// minutos inteiros 0..1440, sem dias duplicados) e o funcionário informado.
// HOTFIX 08 — ELEGIBILIDADE VALIDADA NO BACKEND (não confia no frontend):
//   - dia FUTURO no fuso de São Paulo é recusado (dias futuros não geram crédito/débito);
//   - dia ANTERIOR ao início oficial do Banco de Horas (empresa.data_inicio_banco_horas,
//     fallback 01/10/2026) é recusado (sem faltas fictícias antes do controle).
const DATA_INICIO_BH_PADRAO = '2026-10-01'

function hojeSPISO() {
  // Brasil não adota horário de verão desde 2019: offset fixo UTC-3
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
}

function dataInicioBancoHorasServidor() {
  try {
    const empresas = $app.findRecordsByFilter('empresa', 'id != ""', '-created', 1, 0)
    if (empresas.length > 0) {
      const v = empresas[0].getString('data_inicio_banco_horas')
      if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
    }
  } catch (_) {
    // sem registro de empresa: usa o padrão oficial
  }
  return DATA_INICIO_BH_PADRAO
}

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

  // HOTFIX 08 — elegibilidade no backend: dias futuros e anteriores ao início
  // oficial do Banco de Horas são recusados antes de qualquer gravação.
  const hojeSP = hojeSPISO()
  const inicioBH = dataInicioBancoHorasServidor()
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
