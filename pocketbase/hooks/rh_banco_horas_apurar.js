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
