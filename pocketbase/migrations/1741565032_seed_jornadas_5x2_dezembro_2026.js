migrate(
  (app) => {
    // HOTFIX 09A — Cadastro das quatro novas jornadas 5x2, vigência a partir de 16/12/2026.
    // Dados REAIS definidos pelo dono da empresa (sem dados fictícios).
    // Migration idempotente: localiza cada jornada por nome (índice único em "nome");
    // se já existe, apenas garante os dados corretos (no-op em reaplicação).
    // Nenhum vínculo com funcionário é criado aqui — a vinculação é feita pelo admin
    // na ficha do funcionário (historico_jornadas), fechando a vigência anterior em 15/12/2026.

    const col = app.findCollectionByNameOrId('jornadas')

    // Fabrica uma linha da grade semanal (mesma estrutura usada por JornadaModal e pelo motor de cálculo)
    const diaJornada = (ativo, entrada, iniIntervalo, retIntervalo, saida, duracaoMin) => ({
      ativo: ativo,
      hora_entrada: entrada,
      hora_inicio_intervalo: iniIntervalo,
      hora_retorno_intervalo: retIntervalo,
      hora_saida: saida,
      duracao_min: duracaoMin,
      atravessa_meia_noite: false,
    })

    const folga = () => diaJornada(false, '', '', '', '', 0)

    // JORNADA 01 — 5X2 SEGUNDA A SEXTA
    // Seg a Sex: 08:30-12:00 / 13:00-18:00 -> 8h30 líquidas (510 min) por dia = 42h30 semanais.
    // Folga: sábado e domingo.
    const gradeJ01 = {
      seg: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      ter: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      qua: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      qui: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      sex: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      sab: folga(),
      dom: folga(),
    }

    // JORNADA 02 — 5X2 TERÇA A SÁBADO
    // Ter a Sáb: 08:30-12:00 / 13:00-18:00 -> 8h30 líquidas (510 min) por dia = 42h30 semanais.
    // Folga: domingo e segunda.
    const gradeJ02 = {
      seg: folga(),
      ter: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      qua: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      qui: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      sex: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      sab: diaJornada(true, '08:30', '12:00', '13:00', '18:00', 510),
      dom: folga(),
    }

    // JORNADA 03 — 5X2 LOJA TOPOLÂNDIA
    // Ter a Sáb: 09:30-13:30 / 14:30-18:00 -> 7h30 líquidas (450 min) por dia = 37h30 semanais.
    // Folga: domingo e segunda.
    const gradeJ03 = {
      seg: folga(),
      ter: diaJornada(true, '09:30', '13:30', '14:30', '18:00', 450),
      qua: diaJornada(true, '09:30', '13:30', '14:30', '18:00', 450),
      qui: diaJornada(true, '09:30', '13:30', '14:30', '18:00', 450),
      sex: diaJornada(true, '09:30', '13:30', '14:30', '18:00', 450),
      sab: diaJornada(true, '09:30', '13:30', '14:30', '18:00', 450),
      dom: folga(),
    }

    // JORNADA 04 — 5X2 LOJA CANTO DO MAR
    // Qua a Sáb: 11:00 / almoço 13:00-14:00 / saída 20:00 -> 8h líquidas (480 min) por dia.
    // Domingo: 09:00 às 14:00, SEM intervalo (campos vazios e duracao_min = 300, integral).
    // O motor (getHorarioDiaJornada em src/lib/calculoHoras.ts) só desconta intervalo quando
    // hora_inicio_intervalo E hora_retorno_intervalo estão preenchidos e a diferença > 0 —
    // com os campos vazios, as 5h de domingo são contadas integrais.
    // Os campos permanecem editáveis no JornadaModal para configuração futura (regularização
    // trabalhista), sem retrabalho.
    // Folga: segunda e terça.
    // Carga semanal: 4 x 8h + 5h = 37h.
    const gradeJ04 = {
      seg: folga(),
      ter: folga(),
      qua: diaJornada(true, '11:00', '13:00', '14:00', '20:00', 480),
      qui: diaJornada(true, '11:00', '13:00', '14:00', '20:00', 480),
      sex: diaJornada(true, '11:00', '13:00', '14:00', '20:00', 480),
      sab: diaJornada(true, '11:00', '13:00', '14:00', '20:00', 480),
      dom: diaJornada(true, '09:00', '', '', '14:00', 300),
    }

    const jornadas = [
      {
        nome: '5X2 SEGUNDA A SEXTA',
        hora_entrada: '08:30',
        hora_inicio_intervalo: '12:00',
        hora_retorno_intervalo: '13:00',
        hora_saida: '18:00',
        duracao_jornada_min: 510, // média diária (42h30 / 5 dias = 8h30)
        dias_trabalho: ['seg', 'ter', 'qua', 'qui', 'sex'],
        dias_folga: ['sab', 'dom'],
        grade: gradeJ01,
      },
      {
        nome: '5X2 TERÇA A SÁBADO',
        hora_entrada: '08:30',
        hora_inicio_intervalo: '12:00',
        hora_retorno_intervalo: '13:00',
        hora_saida: '18:00',
        duracao_jornada_min: 510, // média diária (42h30 / 5 dias = 8h30)
        dias_trabalho: ['ter', 'qua', 'qui', 'sex', 'sab'],
        dias_folga: ['dom', 'seg'],
        grade: gradeJ02,
      },
      {
        nome: '5X2 LOJA TOPOLÂNDIA',
        hora_entrada: '09:30',
        hora_inicio_intervalo: '13:30',
        hora_retorno_intervalo: '14:30',
        hora_saida: '18:00',
        duracao_jornada_min: 450, // média diária (37h30 / 5 dias = 7h30)
        dias_trabalho: ['ter', 'qua', 'qui', 'sex', 'sab'],
        dias_folga: ['dom', 'seg'],
        grade: gradeJ03,
      },
      {
        nome: '5X2 LOJA CANTO DO MAR',
        // Referência global = primeiro dia ativo (quarta), retrocompatível com o motor antigo
        hora_entrada: '11:00',
        hora_inicio_intervalo: '13:00',
        hora_retorno_intervalo: '14:00',
        hora_saida: '20:00',
        duracao_jornada_min: 444, // média diária arredondada (37h = 2220 min / 5 dias)
        dias_trabalho: ['qua', 'qui', 'sex', 'sab', 'dom'],
        dias_folga: ['seg', 'ter'],
        grade: gradeJ04,
      },
    ]

    for (const j of jornadas) {
      let rec
      try {
        rec = app.findFirstRecordByData('jornadas', 'nome', j.nome)
      } catch (_) {
        rec = new Record(col)
        rec.set('nome', j.nome)
      }
      rec.set('hora_entrada', j.hora_entrada)
      rec.set('hora_inicio_intervalo', j.hora_inicio_intervalo)
      rec.set('hora_retorno_intervalo', j.hora_retorno_intervalo)
      rec.set('hora_saida', j.hora_saida)
      rec.set('duracao_jornada_min', j.duracao_jornada_min)
      rec.set('dias_trabalho', j.dias_trabalho)
      rec.set('dias_folga', j.dias_folga)
      rec.set('tipo_escala', 'semanal_fixa')
      rec.set('atravessa_meia_noite', false)
      rec.set('ativo', true)
      rec.set('grade_semanal', j.grade)
      app.save(rec)
      console.log('HOTFIX 09A: jornada garantida: ' + j.nome)
    }
  },
  (app) => {
    // Reverter: remove somente as jornadas criadas por esta migration (nunca as antigas)
    const nomes = [
      '5X2 SEGUNDA A SEXTA',
      '5X2 TERÇA A SÁBADO',
      '5X2 LOJA TOPOLÂNDIA',
      '5X2 LOJA CANTO DO MAR',
    ]
    for (const nome of nomes) {
      try {
        const rec = app.findFirstRecordByData('jornadas', 'nome', nome)
        app.delete(rec)
      } catch (_) {}
    }
  },
)
