// Item 8 — Pagamento de Banco de Horas (migração ADITIVA):
// preserva os tipos existentes (credito | debito | ajuste_manual) e acrescenta
// os tipos de movimentação explícitos: pagamento_folha, compensacao, estorno.
// Novos campos: referencia_holerite, data_confirmacao_folha, valor_pago,
// idempotencia (chave de anti-dupla-baixa) e pagamento_estornado_id (link ao
// pagamento revertido). Registros originais NUNCA são alterados ou apagados.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('banco_horas')

    // 1. Novos valores no select `tipo` (mantendo os três existentes)
    const tipoField = col.fields.getByName('tipo')
    const valoresAtuais = tipoField.values || []
    const novosValores = ['pagamento_folha', 'compensacao', 'estorno']
    for (const v of novosValores) {
      if (!valoresAtuais.includes(v)) {
        valoresAtuais.push(v)
      }
    }
    tipoField.values = valoresAtuais

    // 2. Novos campos (aditivos, todos opcionais — não afetam registros antigos)
    const nomesExistentes = new Set(col.fields.map((f) => f.name))
    const camposNovos = [
      {
        name: 'referencia_holerite',
        type: 'text',
      },
      {
        name: 'data_confirmacao_folha',
        type: 'date',
      },
      {
        name: 'valor_pago',
        type: 'number',
        onlyInt: false,
      },
      {
        name: 'idempotencia',
        type: 'text',
      },
      {
        name: 'pagamento_estornado_id',
        type: 'text',
      },
    ]
    const fabricas = {
      text: (c) => new TextField(c),
      date: (c) => new DateField(c),
      number: (c) => new NumberField(c),
    }
    for (const campo of camposNovos) {
      if (!nomesExistentes.has(campo.name)) {
        col.fields.add(fabricas[campo.type](campo))
      }
    }

    // 3. Índices de consulta e de idempotência (único parcial para o novo fluxo)
    const idxExistentes = new Set(col.indexes || [])
    const novosIdx = [
      'CREATE INDEX idx_banco_horas_func_tipo ON banco_horas (funcionario, tipo)',
      'CREATE INDEX idx_banco_horas_idem ON banco_horas (idempotencia)',
      "CREATE UNIQUE INDEX idx_banco_horas_pagamento_idem ON banco_horas (idempotencia) WHERE tipo = 'pagamento_folha'",
    ]
    for (const idx of novosIdx) {
      if (!idxExistentes.has(idx)) {
        col.indexes.push(idx)
      }
    }

    app.save(col)
  },
  (app) => {
    // Down: apenas remove o que é exclusivo desta migração
    try {
      const col = app.findCollectionByNameOrId('banco_horas')
      const tipoField = col.fields.getByName('tipo')
      tipoField.values = (tipoField.values || []).filter(
        (v) => v !== 'pagamento_folha' && v !== 'compensacao' && v !== 'estorno',
      )
      for (const nome of [
        'referencia_holerite',
        'data_confirmacao_folha',
        'valor_pago',
        'idempotencia',
        'pagamento_estornado_id',
      ]) {
        try {
          col.fields.removeByName(nome)
        } catch (_) {}
      }
      col.indexes = (col.indexes || []).filter(
        (i) =>
          !i.includes('idx_banco_horas_func_tipo') &&
          !i.includes('idx_banco_horas_idem') &&
          !i.includes('idx_banco_horas_pagamento_idem'),
      )
      app.save(col)
    } catch (_) {}
  },
)
