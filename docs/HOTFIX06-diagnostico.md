# HOTFIX 06 — DIAGNÓSTICO TÉCNICO (SOMENTE LEITURA) — MHMIXX RH v0.0.67

> **Documento de diagnóstico apenas. Nenhuma correção foi implementada nesta rodada.**
> Cada seção aponta arquivos/funções/linhas exatas e propõe correções em etapas,
> a serem aprovadas pelo dono antes da implementação (regra das 7 etapas).

---

## (1) Situação das 3 jornadas

- **"Segunda a Sexta"** (`svvu3k0ibkqfzmu`): grade_semanal com sáb/dom inativos, 9 vínculos.
  ⚠️ A confirmar na tela Jornadas: valor exato do almoço (1h vs 1h30) e da entrada/saída
  prevista de **sexta** — é o que decide o caso Gabriel (seção 4). Se a saída prevista de
  sexta for 18:00 (campo `hora_saida` fixo), o caso Gabriel muda de sinal (ver seção 4).
- **"SABADO"** (`ikqhunqeym8gy7w`): tipo `escala_6x1`, dias_trabalho seg–sab, almoço da
  segunda corrigido em 10/12/2026 para 12:00–13:30. 4 vínculos.
  **Risco central:** a correção de 10/12 foi feita **editando a jornada in-place**. O motor
  só resolve jornada por DATA via `historico_jornadas` (`calculoHoras.ts:830-842` em
  `construirEspelhoMensal`; `conferenciaPontoService.ts:80-92` em `resolverJornadaDoDia`).
  Se a edição da grade não gerou snapshot em `historico_jornadas` com `data_fim` na versão
  anterior, **toda recomputação de competências anteriores passa a usar o almoço novo
  retroativamente**, alterando previsto/realizado/saldo sem trilha de auditoria.
- **"LOJA TOPO"** (`9novk6i1kvun08k`): **sem `grade_semanal`** — cai no fallback global de
  `getHorarioDiaJornada` (`calculoHoras.ts:242-292`), previsto = 6h/dia (12:00–18:00).
  Detalhe: `hora_inicio_intervalo = hora_retorno = 12:00` → intervalo de duração ZERO.
  Efeito: `temIntervaloConfigurado` é true mas `duracaoIntervaloMin = 0` → intervalo
  automático nunca aplicado (condição `duracaoIntervaloMin > 0`, `calculoHoras.ts:559`).
  Para Pablo (012), nenhuma dedução de almoço é feita — validar com o dono se é intencional.

## (2) Vínculos dos 14 funcionários

Confirmado por consulta (leitura) ao banco:

- **9 funcionários** → "Segunda a Sexta" (`svvu3k0ibkqfzmu`), incluindo Gabriel
  (`7p8003t0g97hkze`).
- **4 funcionários** → "SABADO" (`ikqhunqeym8gy7w`): Luiz 007 (`b9ke4x0nbnr73lq`),
  Tatiane 010 (`al5mkhp4vb0yz6q`), Marcos 013 (`vftjfque3afob44`), Daniel 015
  (`35iocj3sf062hht`).
- **1 funcionário** → "LOJA TOPO" (`9novk6i1kvun08k`): Pablo 012 (`l8u568j67gye4ut`).
- `regime_horas_excedentes` vazio para todos → padrão `banco_horas_acumulativo`.
- Grades (conforme informado, a confirmar visualmente na tela Jornadas):
  - Seg-Sex = seg–qui 9h/dia + sex 8h = 44h semanais;
  - SABADO = seg 10:00–12:00/13:30–18:00 (6h30) + ter–sáb 09:00–12:00/13:30–18:00
    (7h30/dia) = 44h.

## (3) Divergências de cálculo entre telas

**Nenhuma tela usa média diária (528/5 = 8h48 ou 440/6 ≈ 7h20).** Fonte do previsto:

| Tela/serviço                   | Onde pega o previsto                                                                                                                                                                | Respeita data (histórico)?                                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Conferência de Ponto           | `conferenciaPontoService.ts:200-203` → `resolverJornadaDoDia` + `calcularPrevistoJornada(jornadaDia, sigla)`                                                                        | Sim (histórico > atual)                                     |
| Espelho de Ponto               | `construirEspelhoMensal` → `calculoHoras.ts:831-846` (jornada vigente na data)                                                                                                      | Sim, **apenas se existir snapshot em `historico_jornadas`** |
| Rodapé PDF individual/coletivo | `totaisRodapeEspelho.ts:33-51` — soma `d.previstoMinutos`/`d.realizadoMinutos` dos dias já calculados                                                                               | Herda do motor (correto desde o hotfix 05)                  |
| Banco de Horas                 | `bancoHorasRelatorioService.ts` recalcula tudo a partir dos dias do espelho (`recalcularSaldoAcumulado`/`construirExtratoFuncionario`) — não usa a coleção `banco_horas` como fonte | Herda do motor                                              |
| Fechamento (backend)           | `rh_fechamento_status.js` **não calcula nada** — só muda status                                                                                                                     | n/a                                                         |

**Divergências reais:**

1. **"Horas Extras / Faltas" do resumo ≠ Banco de Horas.** `ResumoEspelhoMensal`
   `horasExtrasMinutos`/`horasFaltasMinutos` (`calculoHoras.ts:878-882`) = diferença bruta
   realizado−previsto, **sem tolerâncias do Acordo**; já `totalBancoCreditoMinutos`/
   `totalBancoDebitoMinutos` aplicam tolerância de entrada 10min, 5min/marcação, teto 10min.
2. **Jornada SABADO alterada in-place** (10/12) = divergência retroativa (seção 1).
3. **LOJA TOPO** com intervalo de duração zero: espelho não desconta almoço.

## (4) Caso Gabriel — 13/11 e 27/11 (sextas), jornada Seg-Sex

Assumindo sex previsto 08:00–17:00 (8h, almoço 1h) — **validar com o dono**:

**13/11 — batidas 08:45 e 17:00 (SP):**

- Presença 495min; 2 batidas + intervalo configurado dentro da presença → intervalo
  automático aplicado (`calculoHoras.ts:556-622`): realizado = 495 − 60 = **7h15** (435min).
- Previsto 480min → diferença −45min.
- **Atraso na entrada** (`calculoHoras.ts:983-1008`): 08:45 − 08:00 = 45min > 10min de
  tolerância (`:990`) → **atraso INTEGRAL 45min** → `horasBancoDebitoMinutos += 45` (`:1005`).
- Saída 17:00 = prevista → sem crédito pós-saída.
- **Débito do dia: 45min** ✓ (esperado pelo dono).

**27/11 — batidas 08:12 e 17:31 (SP):**

- Entrada 08:12 = 12min > 10min → **atraso integral 12min** (`:996, :1005`).
- Saída 17:31 > prevista → **crédito pós-saída** (`:1126-1139`): 17:31 − 17:00 = **+31min**.
- **Crédito 31min; débito 12min → líquido +19min** ✓ (esperado pelo dono).

**Consolidado:** débito 57min (45+12), crédito 31min → **saldo bruto −26min** ✓.
As regras do Acordo (5min/marcação, teto 10min — `calculoHoras.ts:1010-1104`) não alteram
o resultado aqui (sem batidas de intervalo reais nem saída antecipada).

⚠️ **Condição crítica:** o crédito de +31min só existe se a **saída prevista de sexta for
17:00**. Se for 18:00 (`hora_saida` fixo da jornada), 17:31 vira **saída antecipada →
débito integral de 29min** (`calculoHoras.ts:1051-1057`) e o dia 27/11 vira −41min.
**Primeiro ponto a validar antes de qualquer correção.**

## (5) Origem e funcionamento das tolerâncias

**Nenhum parâmetro é configurável — todos hardcode no código:**

| Parâmetro                               | Valor                   | Arquivo:linha                                                               | Natureza                                              |
| --------------------------------------- | ----------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------- |
| Tolerância de divergência (Conferência) | 15 min                  | `src/services/conferenciaPontoService.ts:29` (`TOLERANCIA_DIVERGENCIA_MIN`) | Hardcode; exibida em `ConferenciaPonto.tsx:1044-1046` |
| Gatilho de inconsistência               | `\|diferenca\| > 15`    | `conferenciaPontoService.ts:325`                                            | Hardcode                                              |
| Tolerância de entrada (Acordo)          | 10 min, atraso integral | `calculoHoras.ts:990, 996-1005`                                             | Hardcode                                              |
| Demais marcações                        | 5min/marcação           | `calculoHoras.ts:1064-1078`                                                 | Hardcode                                              |
| Teto diário de variações                | 10 min/dia              | `calculoHoras.ts:1081-1096`                                                 | Hardcode                                              |
| Antecedência mínima p/ crédito          | 30 min                  | `calculoHoras.ts:1150, 1164`                                                | Hardcode                                              |
| Dedup de batidas                        | 90 s                    | `calculoHoras.ts:382`                                                       | Hardcode                                              |
| Crédito mínimo pós-saída                | > 0                     | `calculoHoras.ts:1137-1139`                                                 | Hardcode                                              |
| Adicional HE / divisor                  | +50% / divisor CLT      | `horasExtrasRelatorioService.ts` (`DIVISOR_CLT`, `ADICIONAL_HE`)            | Constantes exportadas                                 |
| Hook apuração (backend)                 | valores vêm do body     | `pocketbase/hooks/rh_banco_horas_apurar.js:98-110`                          | Parâmetro do chamador                                 |

Não existe coleção de configuração consultada pelo motor.

## (6) Classificação atual das inconsistências

Tipos existentes (`conferenciaPontoService.ts:31-36, 72-77`) — só 4, sem categoria:

- **Categoria A (exigem tratamento):** `batidas_faltantes` (`:247-272`),
  `registro_incompleto` (`:296-315`), `ordem_invalida` (`:274-293`).
  _Duplicadas/inválidas_ não têm tipo: duplicatas <90s são anuladas silenciosamente pelo
  motor (`calculoHoras.ts:382-438`) e nunca aparecem na conferência.
- **Categoria B (divergências normais de jornada):** `divergencia_jornada` (`:317-340`) —
  dispara para **qualquer** |diferença| > 15min, inclusive atrasos/saídas antecipadas
  legítimos que devem ir para apuração do banco, não para "correção de marcação". É aqui
  que o caso Gabriel (−45min) apareceria como "pendência".
- **Categoria C (regularizadas):** **não existe tipo visual** — dias tratados simplesmente
  **desaparecem** da lista (`diaJaTratado`, `:152-158, :198`), sem badge "regularizada".
  Abonos/atestados cobrem `batidas_faltantes` (`:248-254`) mas não marcam o dia.

**Resposta objetiva:** a classificação atual **NÃO impede o fechamento** —
`rh_fechamento_status.js` (`encerrar_fechamento`, linhas 110-154) grava `status='fechado'`
**sem checar nenhuma inconsistência pendente**; o botão "Concluir fechamento"
(`ConferenciaPonto.tsx:1072-1083`) só exige `!processando`. O problema é o inverso:
categoria B é exibida junto com A nos contadores de "Pendências gerais"
(`ConferenciaPonto.tsx:974-987`), induzindo o dono a "corrigir" marcações legítimas.

## (7) Causa dos problemas visuais restantes (ConferenciaPonto.tsx)

_(causas prováveis por leitura de código — confirmar em DevTools antes de corrigir)_

- **(a) Scroll horizontal na página / (b) coluna Ações cortada / (c) justificativa
  ultrapassando a largura — causa comum:** largura intrínseca da tabela > container, com o
  recorte escondendo o scroll. Container em `:1175` usa `overflow-y-auto overflow-x-hidden`;
  a tabela tem 8 colunas com `min-w-*` somando ~860px (`:1186-1200`) **mais** células com
  `whitespace-nowrap` (`:1218, :1222`) e botões "Aprovar/Detalhes" com `whitespace-nowrap`
  (`:1311, :1320`). O min-content da tabela excede o container; `overflow-x-hidden`
  **corta** a última coluna (Ações) em vez de rolar; a linha expansível `colSpan={8}`
  (`:1331`) herda a largura maior, estendendo o `Input w-full` da justificativa
  (`:1361-1370`) além do visível. Correção provável: deixar a tabela rolar horizontalmente
  (remover `overflow-x-hidden` de `:1175`, deixar o wrapper do `Table` rolar) e/ou reduzir
  min-w/nowrap.
- **(d) Nome truncado no painel superior:** classe `truncate` deliberada no `<p>` de
  `:1157` (e no seletor `:828` e na barra de ações `:1031`) — corta por design quando não
  cabe, sem `title`/tooltip e sem quebra de linha.

## (8) Arquivos/funções/linhas que necessitam de correção

1. `src/services/conferenciaPontoService.ts` — campo `categoria` (A/B/C) em
   `TipoInconsistencia`/`InconsistenciaItem` (`:31-77`); tipos faltantes
   (duplicada/inválida — hoje silenciosos em `calculoHoras.ts:382-438`); tolerância em `:29`.
2. `src/lib/calculoHoras.ts` — extrair tolerâncias hardcoded (`:990`, `:1064`, `:1081`,
   `:1150`) para configuração editável, mantendo valores atuais como default.
3. `src/services/rh.ts` (`jornadasService`) — ao editar `grade_semanal`/horários, gravar
   snapshot em `historico_jornadas` (versão antiga com `data_fim` = dia anterior).
4. **Apuração persistida do Banco de Horas — a coleção `banco_horas` está vazia porque o
   endpoint existe mas nunca é chamado:** `pocketbase/hooks/rh_banco_horas_apurar.js:10`
   expõe `POST /backend/v1/rh/banco-horas/apurar-dia`, porém **nenhum arquivo do frontend
   invoca esse caminho**. `bancoHorasRelatorioService.ts` apenas recalcula em memória;
   `rh_banco_horas_lancar.js`/`rh_banco_horas_pagamento.js` gravam só lançamento/pagamento
   manual. Falta o fluxo que grava (botão "apurar competência" e/ou automático no
   encerramento do fechamento).
5. `src/pages/admin/ConferenciaPonto.tsx` — visuais: `:1175` (overflow-x-hidden),
   `:1186-1200` (min-w), `:1311/:1320` (nowrap), `:1157/:828/:1031` (truncate), `:1361`
   (justificativa herdando largura da tabela).
6. Verificar se o Dashboard usa `resumo.horasExtrasMinutos` (bruto, sem tolerância) como
   "horas extras" — divergência com o Banco (seção 3.1).

## (9) Proposta de correções em etapas independentes (priorizada)

1. **Fix visual da tabela da conferência** (arquivo único, sem risco de cálculo): permitir
   scroll horizontal do painel em vez de cortar; ajustar nowrap/min-w; tooltip ou quebra
   no nome. Testável sozinha no preview.
2. **Snapshot de jornada (historico_jornadas)** ao editar jornada — elimina a
   retroatividade da SABADO. Testável: editar a grade e conferir que outubro/novembro não
   mudam.
3. **Categorias A/B/C na conferência** (campo + badges + filtro): B deixa de exigir
   correção e passa a sugerir "enviar à apuração do banco". Testável com o caso Gabriel
   (deve aparecer como B).
4. **Apuração persistida do Banco de Horas**: chamar `apurar-dia` por dia/competência
   (botão "Apurar competência" e/ou automático no encerramento do fechamento),
   reaproveitando o hook idempotente existente. Testável: rodar para Gabriel e ver os
   lançamentos (débitos 45+12min; crédito 31min) na coleção `banco_horas`.
5. **Centralização das tolerâncias** (10 entrada, 5/marcação, teto 10, divergência 15,
   antecedência 30) em coleção de configurações — por último, porque toca o motor.
6. **Validar com o dono a saída prevista de sexta (17:00 vs 18:00)** antes da etapa 4 —
   muda o resultado do caso Gabriel de +19 para −41 no dia 27/11.
