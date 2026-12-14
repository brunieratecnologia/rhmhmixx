// HOTFIX 07C.1 — Data oficial de início do Banco de Horas (v0.0.72).
// Campo de data opcional em `empresa`: a apuração automática do banco de horas
// passa a começar apenas nesta data (o proprietário confirmou 01/10/2026).
// Aditiva e idempotente: se o campo já existir, a migração é no-op.
// Nenhum registro existente é alterado; banco_horas permanece como está.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('empresa')
    if (col.fields.getByName('data_inicio_banco_horas')) {
      return
    }
    col.fields.add(
      new DateField({
        name: 'data_inicio_banco_horas',
        min: '2020-01-01',
        max: '2099-12-31',
        required: false,
      }),
    )
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('empresa')
      col.fields.removeByName('data_inicio_banco_horas')
      app.save(col)
    } catch (_) {}
  },
)
