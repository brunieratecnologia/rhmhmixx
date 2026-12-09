// Hotfix 03 — Regime de tratamento das horas excedentes por funcionário (migração ADITIVA).
// Campo opcional em `funcionarios`:
//   - banco_horas_acumulativo (padrão: registro vazio é tratado como este regime)
//   - pagamento_mensal
// Nenhum funcionário é fixado aqui: o administrador escolhe manualmente no cadastro.
// Nenhum registro de banco_horas é alterado.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios')
    if (col.fields.getByName('regime_horas_excedentes')) {
      return
    }
    col.fields.add(
      new SelectField({
        name: 'regime_horas_excedentes',
        values: ['banco_horas_acumulativo', 'pagamento_mensal'],
        maxSelect: 1,
        required: false,
      }),
    )
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('funcionarios')
      col.fields.removeByName('regime_horas_excedentes')
      app.save(col)
    } catch (_) {}
  },
)
