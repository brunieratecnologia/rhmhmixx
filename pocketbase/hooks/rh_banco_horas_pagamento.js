// Item 8 — Endpoints de PAGAMENTO e ESTORNO de Banco de Horas (MHMIXX).
//
// Regras implementadas:
// - Apenas usuários com role 'admin' podem registrar pagamento ou estornar
//   (RH consulta e apura, mas NÃO confirma pagamento em folha).
// - Validação de saldo: recusa pagamento maior que o saldo em aberto (FIFO).
// - FIFO: baixa os créditos mais antigos primeiro, coerente com
//   calcularCreditosAbertosBancoHoras (crédito vence em geracao + 6 meses).
// - Prevenção de dupla baixa: idempotencia obrigatória e única por pagamento;
//   a mesma chave reenviada devolve o pagamento já existente sem nova baixa.
// - Estorno controlado: cria lançamento complementar tipo 'estorno' que
//   devolve o saldo, marca o pagamento com pagamento_estornado_id e NUNCA
//   apaga o registro original (regra permanente do projeto).
// - Toda movimentação grava em logs_auditoria com usuário, motivo e valores.
//
// Tipos de movimentação tratados EXPLICITAMENTE (nunca "tudo que não é
// débito é crédito"):
//   credito, estorno, ajuste_manual positivo  → ENTRAM na fila de créditos
//   debito, pagamento_folha, compensacao,
//   ajuste_manual negativo                    → CONSOMEM créditos (FIFO)

routerAdd(
  'POST',
  '/backend/v1/rh/banco-horas/pagamento',
  (e) => {
    const auth = e.auth
    if (!auth) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    // Controle de autorização no backend: SOMENTE admin confirma pagamento
    const role = auth.getString('role')
    if (role !== 'admin') {
      return e.json(403, {
        success: false,
        message:
          'Acesso negado. Apenas administradores podem confirmar pagamento de banco de horas em folha.',
      })
    }

    const body = e.requestInfo().body || {}
    const funcionarioId = (body.funcionario || '').toString().trim()
    const minutos = parseInt(body.minutos, 10)
    const dataConfirmacaoFolha = (body.data_confirmacao_folha || '').toString().trim()
    const referenciaHolerite = (body.referencia_holerite || '').toString().trim()
    const motivo = (body.motivo || '').toString().trim()
    const idempotencia = (body.idempotencia || '').toString().trim()
    const valorPago = parseFloat(body.valor_pago)
    // Hotfix 03 — competência quitada (último dia do mês, AAAA-MM-DD). Quando
    // informada, só créditos/débitos até essa data entram no cálculo: créditos
    // posteriores à competência NUNCA são baixados por este pagamento.
    const competenciaAte = (body.competencia_ate || '').toString().trim()
    if (competenciaAte && !/^\d{4}-\d{2}-\d{2}$/.test(competenciaAte)) {
      return e.json(400, {
        success: false,
        message: 'Competência inválida. Use o formato AAAA-MM-DD.',
      })
    }

    if (
      !funcionarioId ||
      isNaN(minutos) ||
      minutos <= 0 ||
      !dataConfirmacaoFolha ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dataConfirmacaoFolha) ||
      !motivo
    ) {
      return e.json(400, {
        success: false,
        message:
          'Campos obrigatórios: funcionário, minutos (> 0), data da confirmação do pagamento em folha (AAAA-MM-DD) e motivo.',
      })
    }

    if (!idempotencia) {
      return e.json(400, {
        success: false,
        message: 'Chave de idempotência obrigatória para prevenir dupla baixa.',
      })
    }

    // Idempotência: pagamento com a MESMA chave já registrado não é baixado de novo
    const existentes = $app.findRecordsByFilter(
      'banco_horas',
      "idempotencia = '" + idempotencia.replace(/'/g, "''") + "'",
      '',
      1,
      0,
    )
    if (existentes.length > 0) {
      const p = existentes[0]
      return e.json(200, {
        success: true,
        duplicado: true,
        message:
          'Pagamento já registrado anteriormente com esta chave de idempotência (nenhuma baixa adicional foi efetuada).',
        registro: {
          id: p.id,
          funcionario: p.getString('funcionario'),
          tipo: p.getString('tipo'),
          minutos: p.getInt('minutos'),
          data_referencia: p.getString('data_referencia'),
          idempotencia: p.getString('idempotencia'),
        },
      })
    }

    // Funcionário deve existir e não pode estar desligado para NOVO pagamento
    let func = null
    try {
      func = $app.findRecordById('funcionarios', funcionarioId)
    } catch (_) {
      return e.json(404, { success: false, message: 'Funcionário não encontrado.' })
    }
    if (func.getString('situacao') === 'desligado') {
      return e.json(400, {
        success: false,
        message:
          'Não é permitido registrar pagamento de banco de horas para funcionários desligados.',
      })
    }

    // ---- Apuração do saldo em aberto com FIFO (mesma regra do relatório) ----
    const lancamentos = $app.findRecordsByFilter(
      'banco_horas',
      "funcionario = '" + funcionarioId + "'",
      'data_referencia,created',
      0,
      0,
    )

    const filaCreditos = [] // { id, dataGeracao, restante }
    for (const l of lancamentos) {
      const tipo = l.getString('tipo')
      const minutosRec = l.getInt('minutos')
      const dataRef = (l.getString('data_referencia') || '').slice(0, 10)
      if (competenciaAte && dataRef > competenciaAte) continue
      if (
        tipo === 'credito' ||
        tipo === 'estorno' ||
        (tipo === 'ajuste_manual' && minutosRec > 0)
      ) {
        // estorno DEVOLVE saldo → entra na fila como crédito disponível
        filaCreditos.push({ id: l.id, dataGeracao: dataRef, restante: minutosRec })
      } else if (
        tipo === 'debito' ||
        tipo === 'pagamento_folha' ||
        tipo === 'compensacao' ||
        (tipo === 'ajuste_manual' && minutosRec < 0)
      ) {
        // baixa FIFO dos créditos mais antigos primeiro
        let falta = Math.abs(minutosRec)
        for (const c of filaCreditos) {
          if (falta <= 0) break
          if (c.restante <= 0) continue
          const consumo = Math.min(c.restante, falta)
          c.restante -= consumo
          falta -= consumo
        }
      }
    }

    // Funções auxiliares (dentro do callback — pb_hooks não permite
    // declarações de função no escopo superior do arquivo)
    function formatarHoras(min) {
      const sinal = min < 0 ? '-' : ''
      const abs = Math.abs(min || 0)
      const h = Math.floor(abs / 60)
      const m = abs % 60
      return sinal + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
    }

    function gravarAuditoria(usuarioId, acao, entidadeId, detalhes) {
      try {
        const auditCol = $app.findCollectionByNameOrId('logs_auditoria')
        const audit = new Record(auditCol)
        if (usuarioId) audit.set('usuario', usuarioId)
        audit.set('acao', acao)
        audit.set('entidade', 'banco_horas')
        audit.set('entidade_id', entidadeId)
        audit.set('detalhes', detalhes)
        audit.set('nivel', 'sensivel')
        audit.set('data', new Date().toISOString())
        $app.save(audit)
      } catch (err) {
        console.log('Erro ao gravar auditoria de banco de horas:', err)
      }
    }

    // Saldo em aberto = soma do restante dos créditos da fila
    let saldoAberto = 0
    for (const c of filaCreditos) {
      saldoAberto += c.restante
    }

    if (saldoAberto < minutos) {
      return e.json(400, {
        success: false,
        message:
          'Saldo insuficiente para o pagamento solicitado. Saldo disponível em aberto: ' +
          formatarHoras(saldoAberto) +
          '. Solicitado: ' +
          formatarHoras(minutos) +
          '.',
      })
    }

    // ---- Baixa FIFO efetiva dos créditos (rastreabilidade no audit log) ----
    let restantePagamento = minutos
    const compensacoes = []
    for (const c of filaCreditos) {
      if (restantePagamento <= 0) break
      if (c.restante <= 0) continue
      const consumo = Math.min(c.restante, restantePagamento)
      c.restante -= consumo
      restantePagamento -= consumo
      compensacoes.push(c.id + ' (' + consumo + ' min)')
    }

    // ---- Persistência do pagamento ----
    const col = $app.findCollectionByNameOrId('banco_horas')
    const parts = (competenciaAte || dataConfirmacaoFolha).split('-')
    const rec = new Record(col)
    rec.set('funcionario', func.id)
    rec.set('data_referencia', dataConfirmacaoFolha)
    rec.set('tipo', 'pagamento_folha')
    rec.set('minutos', minutos)
    rec.set('motivo', motivo)
    rec.set('usuario_responsavel', auth.id)
    rec.set('competencia_ano', parseInt(parts[0], 10))
    rec.set('competencia_mes', parseInt(parts[1], 10))
    if (referenciaHolerite) rec.set('referencia_holerite', referenciaHolerite)
    rec.set('data_confirmacao_folha', dataConfirmacaoFolha + ' 12:00:00.000Z')
    if (!isNaN(valorPago) && valorPago > 0) rec.set('valor_pago', valorPago)
    rec.set('idempotencia', idempotencia)
    $app.save(rec)

    // Auditoria completa (inclui quais créditos FIFO foram baixados)
    gravarAuditoria(
      auth.id,
      'pagamento_banco_horas',
      rec.id,
      'Pagamento de banco de horas confirmado em folha para ' +
        func.getString('nome') +
        ': ' +
        formatarHoras(minutos) +
        ' ref. folha ' +
        dataConfirmacaoFolha +
        (referenciaHolerite ? ' (holerite ' + referenciaHolerite + ')' : '') +
        (!isNaN(valorPago) && valorPago > 0 ? ', valor pago R$ ' + valorPago.toFixed(2) : '') +
        '. Baixa FIFO: ' +
        (compensacoes.length > 0 ? compensacoes.join('; ') : 'sem créditos') +
        '. Motivo: ' +
        motivo,
    )

    const saldoFinal = saldoAberto - minutos
    return e.json(200, {
      success: true,
      message:
        'Pagamento de ' +
        formatarHoras(minutos) +
        ' registrado. Saldo restante do colaborador: ' +
        formatarHoras(Math.max(saldoFinal, 0)) +
        '.',
      registro: {
        id: rec.id,
        funcionario: func.id,
        tipo: 'pagamento_folha',
        minutos: minutos,
        data_referencia: dataConfirmacaoFolha,
        referencia_holerite: referenciaHolerite,
        idempotencia: idempotencia,
      },
      saldo_restante_minutos: Math.max(saldoFinal, 0),
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/rh/banco-horas/estornar',
  (e) => {
    const auth = e.auth
    if (!auth) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    // Somente admin estorna (estorno mexe em registro confirmado em folha)
    const role = auth.getString('role')
    if (role !== 'admin') {
      return e.json(403, {
        success: false,
        message:
          'Acesso negado. Apenas administradores podem estornar pagamentos de banco de horas.',
      })
    }

    const body = e.requestInfo().body || {}
    const pagamentoId = (body.pagamento_id || '').toString().trim()
    const motivo = (body.motivo || '').toString().trim()

    if (!pagamentoId || !motivo) {
      return e.json(400, {
        success: false,
        message: 'Campos obrigatórios: pagamento_id e motivo do estorno.',
      })
    }

    let pagamento = null
    try {
      pagamento = $app.findRecordById('banco_horas', pagamentoId)
    } catch (_) {
      return e.json(404, { success: false, message: 'Pagamento não encontrado.' })
    }

    if (pagamento.getString('tipo') !== 'pagamento_folha') {
      return e.json(400, {
        success: false,
        message: 'Somente lançamentos do tipo pagamento_folha podem ser estornados.',
      })
    }

    if (pagamento.getString('pagamento_estornado_id')) {
      return e.json(400, {
        success: false,
        message: 'Este pagamento já foi estornado anteriormente.',
      })
    }

    let func = null
    try {
      func = $app.findRecordById('funcionarios', pagamento.getString('funcionario'))
    } catch (_) {
      return e.json(404, { success: false, message: 'Funcionário do pagamento não encontrado.' })
    }

    const minutos = pagamento.getInt('minutos')
    const dataReferencia = pagamento.getString('data_referencia')
    const idempotenciaEstorno = 'estorno-' + pagamentoId

    // Funções auxiliares (dentro do callback — pb_hooks não permite
    // declarações de função no escopo superior do arquivo)
    function formatarHoras(min) {
      const sinal = min < 0 ? '-' : ''
      const abs = Math.abs(min || 0)
      const h = Math.floor(abs / 60)
      const m = abs % 60
      return sinal + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
    }

    function gravarAuditoria(usuarioId, acao, entidadeId, detalhes) {
      try {
        const auditCol = $app.findCollectionByNameOrId('logs_auditoria')
        const audit = new Record(auditCol)
        if (usuarioId) audit.set('usuario', usuarioId)
        audit.set('acao', acao)
        audit.set('entidade', 'banco_horas')
        audit.set('entidade_id', entidadeId)
        audit.set('detalhes', detalhes)
        audit.set('nivel', 'sensivel')
        audit.set('data', new Date().toISOString())
        $app.save(audit)
      } catch (err) {
        console.log('Erro ao gravar auditoria de banco de horas:', err)
      }
    }

    // Idempotência do estorno também por chave única
    const estornosExistentes = $app.findRecordsByFilter(
      'banco_horas',
      "idempotencia = '" + idempotenciaEstorno + "'",
      '',
      1,
      0,
    )
    if (estornosExistentes.length > 0) {
      return e.json(200, {
        success: true,
        duplicado: true,
        message: 'Estorno já registrado anteriormente para este pagamento.',
        registro: { id: estornosExistentes[0].id },
      })
    }

    // ESTORNO: registro complementar tipo 'estorno' que DEVOLVE o saldo.
    // O registro original do pagamento NUNCA é apagado (regra do projeto) —
    // apenas marcado com pagamento_estornado_id.
    const col = $app.findCollectionByNameOrId('banco_horas')
    const rec = new Record(col)
    rec.set('funcionario', func.id)
    rec.set('data_referencia', dataReferencia)
    rec.set('tipo', 'estorno')
    rec.set('minutos', minutos)
    rec.set('motivo', 'Estorno do pagamento ' + pagamentoId + '. Motivo: ' + motivo)
    rec.set('usuario_responsavel', auth.id)
    const parts = dataReferencia.split('-')
    rec.set('competencia_ano', parseInt(parts[0], 10) || 0)
    rec.set('competencia_mes', parseInt(parts[1], 10) || 0)
    rec.set('data_confirmacao_folha', new Date().toISOString().slice(0, 10) + ' 12:00:00.000Z')
    rec.set('idempotencia', idempotenciaEstorno)
    rec.set('pagamento_estornado_id', pagamentoId)
    $app.save(rec)

    // Marca o pagamento original como estornado (registro original preservado)
    pagamento.set('pagamento_estornado_id', rec.id)
    $app.save(pagamento)

    gravarAuditoria(
      auth.id,
      'estorno_pagamento_banco_horas',
      rec.id,
      'Estorno de pagamento de banco de horas de ' +
        func.getString('nome') +
        ': devolvidos ' +
        formatarHoras(minutos) +
        ' ao saldo (pagamento original ' +
        pagamentoId +
        ' preservado, marcado como estornado). Motivo: ' +
        motivo,
    )

    return e.json(200, {
      success: true,
      message:
        'Estorno registrado: ' +
        formatarHoras(minutos) +
        ' devolvidos ao saldo de ' +
        func.getString('nome') +
        '.',
      registro: {
        id: rec.id,
        funcionario: func.id,
        tipo: 'estorno',
        minutos: minutos,
        pagamento_estornado_id: pagamentoId,
      },
    })
  },
  $apis.requireAuth(),
)
