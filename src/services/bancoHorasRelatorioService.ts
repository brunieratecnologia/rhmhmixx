import {
  construirEspelhoMensal,
  DiaEspelhoCalculado,
  minutesToTimeString,
  minutesToSignedString,
  minutesToHoursText,
} from '@/lib/calculoHoras'
import type {
  Funcionario,
  HistoricoJornada,
  RegistroHorario,
  TratamentoPonto,
  Ausencia,
  Ferias,
  Jornada,
  BancoHorasLancamento,
  Feriado,
} from '@/types/rh'
import { feriadosService, empresaService } from './rh'
import pb from '@/lib/pocketbase/client'

/**
 * HOTFIX 07C.1 — Data oficial de início do Banco de Horas.
 * Padrão 01/10/2026, confirmado pelo proprietário (mês de implantação do ponto
 * foi setembro/2026; o controle oficial do banco começou em 01/10/2026).
 */
export const DATA_INICIO_BANCO_HORAS_PADRAO = '2026-10-01'

/**
 * HOTFIX 07C.1 — DATA OFICIAL DE INÍCIO DO BANCO DE HORAS.
 * O controle do banco de horas só vale a partir da data configurada em
 * Configurações → Empresa (`empresa.data_inicio_banco_horas`, padrão
 * 01/10/2026 — confirmado pelo proprietário). Competências ANTERIORES a essa
 * data não são apuradas (não geram débito de ausência nem crédito); já as
 * movimentações gravadas (pagamentos, compensações, ajustes e estornos) de
 * qualquer período continuam sendo exibidas normalmente — o corte é sobre a
 * APURAÇÃO AUTOMÁTICA, não sobre o extrato financeiro.
 */
export async function getDataInicioBancoHoras(): Promise<string> {
  try {
    const empresa = await empresaService.get()
    const data = (
      empresa as { data_inicio_banco_horas?: string } | null
    )?.data_inicio_banco_horas?.slice(0, 10)
    if (data && /^\d{4}-\d{2}-\d{2}$/.test(data)) return data
  } catch (err) {
    console.warn('Não foi possível ler a data oficial de início do Banco de Horas:', err)
  }
  return DATA_INICIO_BANCO_HORAS_PADRAO
}

/**
 * Converte a data oficial para a competência (AAAA-MM) em que a apuração
 * automática começa. Sem data válida, devolve null (sem corte).
 */
export function competenciaInicioBancoHoras(dataInicioISO: string): string | null {
  if (!dataInicioISO || !/^\d{4}-\d{2}-\d{2}$/.test(dataInicioISO)) return null
  return dataInicioISO.slice(0, 7)
}

export interface ExtratoItemBancoHoras {
  id: string
  data: string // YYYY-MM-DD
  tipo: 'credito' | 'debito'
  /** Id do registro em banco_horas quando origem = ajuste_admin (permite estorno) */
  bancoHorasId?: string
  /** Tipo real do lançamento persistido (pagamento_folha, compensacao, estorno...) */
  tipoLancamento?: string
  estornado?: boolean
  minutos: number
  horasFormatadas: string
  origem:
    | 'trabalho_pos_saida'
    | 'antecipacao_entrada'
    | 'dia_folga'
    | 'ajuste_admin'
    | 'atraso_tolerancia'
    | 'variacoes_marcacoes'
    | 'falta_injustificada'
  origemLabel: string
  descricao: string
  saldoAcumuladoMinutos?: number
  saldoAcumuladoFormatado?: string
  responsavelNome?: string
  atrasoOcorrencia?: string
  dataLimiteCompensacao?: string // Cláusula 8: data-limite de compensação do crédito (geração + 6 meses)
}

export interface FuncionarioBancoHorasResumo {
  funcionario: Funcionario
  matricula: string
  nome: string
  departamentoNome: string
  cargoNome: string
  jornadaNome: string
  situacao: string
  /** Hotfix 04 — regime de horas excedentes do colaborador (selo/botão de quitação mensal) */
  regimeHorasExcedentes?: 'banco_horas_acumulativo' | 'pagamento_mensal'
  // Período selecionado
  creditosPeriodoMinutos: number
  creditosPeriodoFormatado: string
  debitosPeriodoMinutos: number
  debitosPeriodoFormatado: string
  saldoPeriodoMinutos: number
  saldoPeriodoFormatado: string
  // Saldo acumulado APENAS das competências anteriores à competência consultada
  saldoAnteriorAcumuladoMinutos?: number
  saldoAnteriorAcumuladoFormatado?: string
  // Saldo geral histórico acumulado ATÉ a data de corte (fim da competência consultada)
  saldoTotalMinutos: number
  saldoTotalFormatado: string
  // Quantidade de ocorrências de atraso no período
  totalAtrasosPeriodo: number
  // Extrato completo ordenado por data (todas as competências até a data de corte)
  extrato: ExtratoItemBancoHoras[]
  // Cláusula 8 — créditos em aberto (FIFO): vencidos (>6 meses) a pagar como HE +50%
  creditosAbertosMinutosNoPrazo?: number
  creditosAbertosMinutosVencidos?: number
  creditosAbertosMinutosVencidosFormatado?: string
  creditosAbertos?: CreditoAbertoBancoHoras[]
}

export interface RelatorioBancoHorasGeral {
  ano: number
  mes: number // 1 a 12
  funcionarios: FuncionarioBancoHorasResumo[]
  totalCreditosMinutos: number
  totalCreditosFormatado: string
  totalDebitosMinutos: number
  totalDebitosFormatado: string
  saldoGeralEmpresaMinutos: number
  saldoGeralEmpresaFormatado: string
  funcionariosSaldoNegativoCount: number
  totalFuncionariosAtivos: number
  // Cláusula 8 — totais de créditos em aberto (FIFO): vencidos a pagar HE +50%
  totalCreditosAbertosVencidosMinutos?: number
  totalCreditosAbertosVencidosFormatado?: string
  totalCreditosAbertosNoPrazoMinutos?: number
  totalCreditosAbertosNoPrazoFormatado?: string
}

/**
 * FONTE LÓGICA ÚNICA — recálculo do saldo acumulado cronológico de um extrato.
 * Ordena os itens por data (e id como desempate), acumula o saldo linha a linha
 * com sinal (+HH:MM / −HH:MM) e devolve o extrato invertido para exibição
 * (mais recente primeiro). Reutilizado por construirExtratoFuncionario e pela
 * composição do histórico multi-competência.
 */
export function recalcularSaldoAcumulado(itens: ExtratoItemBancoHoras[]): ExtratoItemBancoHoras[] {
  const ordenados = [...itens].sort((a, b) => {
    if (a.data !== b.data) return a.data.localeCompare(b.data)
    return a.id.localeCompare(b.id)
  })

  let acumulado = 0
  for (const item of ordenados) {
    if (item.tipo === 'credito') {
      acumulado += item.minutos
    } else if (item.tipo === 'debito') {
      acumulado -= item.minutos
    }
    item.saldoAcumuladoMinutos = acumulado
    item.saldoAcumuladoFormatado = minutesToSignedString(acumulado)
  }

  return ordenados.reverse()
}

/**
 * DATA DE CORTE — mantém apenas lançamentos cuja data_referencia é anterior ou
 * igual ao fim da competência consultada. Uma consulta histórica a uma
 * competência NUNCA utiliza pagamentos ou lançamentos futuros.
 */
export function filtrarLancamentosAteDataCorte(
  lancamentos: BancoHorasLancamento[],
  dataCorteISO: string, // YYYY-MM-DD (fim da competência consultada)
): BancoHorasLancamento[] {
  return lancamentos.filter((l) => {
    const data = (l.data_referencia || '').slice(0, 10)
    return !!data && data <= dataCorteISO
  })
}

/**
 * FONTE LÓGICA ÚNICA — remove da coleção `banco_horas` os lançamentos
 * automáticos de apuração, pois os mesmos créditos/débitos já são
 * recalculados pelo motor do espelho de ponto. Sem isso, cada crédito
 * apareceria DUPLICADO no extrato (uma vez recalculado, uma vez persistido).
 */
export function removerLancamentosAutomaticos(
  lancamentos: BancoHorasLancamento[],
): BancoHorasLancamento[] {
  return lancamentos.filter((l) => !(l.motivo || '').trim().startsWith('Apuração automática'))
}

/**
 * Carrega e calcula o relatório de banco de horas consolidado para a competência indicada.
 *
 * CORREÇÃO DO SALDO HISTÓRICO (item 3):
 * - O extrato é composto por TODAS as competências anteriores pertinentes até a
 *   data de corte (fim do mês consultado), apuradas mês a mês pelo motor do
 *   espelho de ponto (fonte lógica única), somadas aos lançamentos manuais
 *   persistidos em `banco_horas`.
 * - A consulta histórica NÃO utiliza pagamentos/lançamentos futuros: tudo é
 *   filtrado por `<= fim da competência consultada`.
 * - Ex.: Outubro +10h, Novembro +5h, pagamento confirmado em dezembro −4h →
 *   saldo em novembro: +15h; saldo após o pagamento de dezembro: +11h.
 */
export async function carregarDadosRelatorioBancoHoras(
  ano: number,
  mes: number,
): Promise<RelatorioBancoHorasGeral> {
  const padMes = String(mes).padStart(2, '0')
  const startStr = `${ano}-${padMes}-01`
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  const endStr = `${ano}-${padMes}-${String(ultimoDia).padStart(2, '0')}`
  const competenciaAlvo = `${ano}-${padMes}`

  // HOTFIX 07C.8C.3D.3 — limite EXCLUSIVO de fim de competência para campos
  // datetime do PocketBase (gravados como "AAAA-MM-DD 00:00:00.000Z").
  // Comparar esses campos com a data pura do último dia (`<= "AAAA-MM-11-30"`)
  // excluía TODAS as marcações do último dia da competência (ex.: 30/11,
  // gravado como "2026-11-30 00:00:00.000Z" > "2026-11-30"), gerando falta
  // integral espúria e saldo acumulado divergente conforme a competência
  // consultada. O corte exclusivo no início do dia seguinte inclui o último
  // dia integralmente, sem depender do formato de armazenamento.
  const proximoMesNum = mes === 12 ? 1 : mes + 1
  const proximoMesAno = mes === 12 ? ano + 1 : ano
  const endExclusiveStr = `${proximoMesAno}-${String(proximoMesNum).padStart(2, '0')}-01`

  // HOTFIX 07C.1 — data oficial de início do Banco de Horas (padrão 01/10/2026)
  const dataInicioBancoHoras = await getDataInicioBancoHoras()
  const competenciaCorteOficial = competenciaInicioBancoHoras(dataInicioBancoHoras)

  // 1. Carrega todos os funcionários com relacionamentos
  const todosFuncionarios = await pb.collection('funcionarios').getFullList<Funcionario>({
    sort: 'matricula,nome',
    expand: 'cargo,departamento,jornada_atual',
  })

  // 2. Registros de horário: TODO o histórico ATÉ a data de corte (nunca dados futuros)
  // HOTFIX 07C.8C.3D.3 — data_utc é datetime: limite exclusivo no dia seguinte à competência
  const todosRegistros = await pb.collection('registros_horario').getFullList<RegistroHorario>({
    filter: `data_utc < "${endExclusiveStr} 00:00:00.000Z"`,
    sort: 'data_utc,hora_utc',
  })

  // 3. Tratamentos de ponto: TODO o histórico até a data de corte
  const todosTratamentos = await pb.collection('tratamentos_ponto').getFullList<TratamentoPonto>({
    filter: `data_registro <= "${endStr}"`,
    sort: 'data_registro,hora_registro',
    expand: 'usuario_responsavel',
  })

  // 4. Ausências iniciadas até a data de corte
  // HOTFIX 07C.8C.3D.3 — data_inicio é datetime: limite exclusivo no dia seguinte
  // (formato de armazenamento verificado no schema e nos dados reais:
  //  "2026-11-10 00:00:00.000Z")
  const todasAusencias = await pb.collection('ausencias').getFullList<Ausencia>({
    filter: `data_inicio < "${endExclusiveStr} 00:00:00.000Z"`,
    expand: 'documentos',
  })

  // 5. Férias iniciadas até a data de corte
  // HOTFIX 07C.8C.3D.3 — data_inicio é datetime: limite exclusivo no dia seguinte
  // (formato de armazenamento verificado no schema e nos dados reais:
  //  "2026-10-10 00:00:00.000Z")
  const todasFerias = await pb.collection('ferias').getFullList<Ferias>({
    filter: `status != "cancelada" && data_inicio < "${endExclusiveStr} 00:00:00.000Z"`,
  })

  // 6. Histórico de jornadas (integral — o motor resolve a jornada vigente por data)
  const todosHistoricosJornadas = await pb
    .collection('historico_jornadas')
    .getFullList<HistoricoJornada>({
      sort: '-data_inicio',
      expand: 'jornada',
    })

  // 7. Lançamentos persistidos em banco_horas ATÉ a data de corte (sem pagamentos
  //    futuros) e sem os automáticos de apuração, já recalculados pelo espelho
  //    (fonte lógica única — evita duplicidade).
  // HOTFIX 07C.8C.3D.3 — data_referencia é datetime: limite exclusivo no dia seguinte
  // (formato de armazenamento verificado no schema; antes: `<= endStr 23:59:59`)
  const lancamentosBrutos = await pb.collection('banco_horas').getFullList<BancoHorasLancamento>({
    filter: `data_referencia < "${endExclusiveStr} 00:00:00.000Z"`,
    sort: '-data_referencia,-created',
    expand: 'usuario_responsavel',
  })
  const todosLancamentosManuais = removerLancamentosAutomaticos(
    filtrarLancamentosAteDataCorte(lancamentosBrutos, endStr),
  )

  // 8. Feriados de cada ano envolvido no histórico (recorrentes + ano específico)
  const anosEnvolvidos = new Set<number>([ano])
  for (const reg of todosRegistros) anosEnvolvidos.add(parseInt(reg.data_utc.slice(0, 4), 10))
  for (const trt of todosTratamentos)
    if (trt.data_registro) anosEnvolvidos.add(parseInt(trt.data_registro.slice(0, 4), 10))
  for (const lan of todosLancamentosManuais)
    if (lan.data_referencia) anosEnvolvidos.add(parseInt(lan.data_referencia.slice(0, 4), 10))

  const feriadosPorAno = new Map<number, Feriado[]>()
  for (const anoRef of anosEnvolvidos) {
    if (isNaN(anoRef)) continue
    try {
      feriadosPorAno.set(anoRef, await feriadosService.listByAno(anoRef, true))
    } catch (err) {
      console.warn(`Erro ao carregar feriados de ${anoRef} para o banco de horas:`, err)
      feriadosPorAno.set(anoRef, [])
    }
  }

  // Agrupar coleções por ID de funcionário para performance O(N)
  const registrosPorFunc = new Map<string, RegistroHorario[]>()
  for (const reg of todosRegistros) {
    if (!registrosPorFunc.has(reg.funcionario)) registrosPorFunc.set(reg.funcionario, [])
    registrosPorFunc.get(reg.funcionario)!.push(reg)
  }

  const tratamentosPorFunc = new Map<string, TratamentoPonto[]>()
  for (const trat of todosTratamentos) {
    if (!tratamentosPorFunc.has(trat.funcionario)) tratamentosPorFunc.set(trat.funcionario, [])
    tratamentosPorFunc.get(trat.funcionario)!.push(trat)
  }

  const ausenciasPorFunc = new Map<string, Ausencia[]>()
  for (const aus of todasAusencias) {
    if (!ausenciasPorFunc.has(aus.funcionario)) ausenciasPorFunc.set(aus.funcionario, [])
    ausenciasPorFunc.get(aus.funcionario)!.push(aus)
  }

  const feriasPorFunc = new Map<string, Ferias[]>()
  for (const fer of todasFerias) {
    if (!feriasPorFunc.has(fer.funcionario)) feriasPorFunc.set(fer.funcionario, [])
    feriasPorFunc.get(fer.funcionario)!.push(fer)
  }

  const histJornadasPorFunc = new Map<
    string,
    { data_inicio: string; data_fim?: string; jornada: Jornada }[]
  >()
  for (const h of todosHistoricosJornadas) {
    if (!histJornadasPorFunc.has(h.funcionario)) histJornadasPorFunc.set(h.funcionario, [])
    histJornadasPorFunc.get(h.funcionario)!.push({
      data_inicio: h.data_inicio,
      data_fim: h.data_fim,
      jornada: (h.expand?.jornada || null) as Jornada,
    })
  }

  const lancamentosManuaisPorFunc = new Map<string, BancoHorasLancamento[]>()
  for (const bh of todosLancamentosManuais) {
    if (!lancamentosManuaisPorFunc.has(bh.funcionario)) {
      lancamentosManuaisPorFunc.set(bh.funcionario, [])
    }
    lancamentosManuaisPorFunc.get(bh.funcionario)!.push(bh)
  }

  // Processar cada funcionário usando o motor de cálculo do espelho de ponto
  const listaFuncionariosResumo: FuncionarioBancoHorasResumo[] = []

  let totalCreditosMinutosGeral = 0
  let totalDebitosMinutosGeral = 0
  let funcionariosNegativos = 0
  let totalAbertosVencidosGeral = 0
  let totalAbertosNoPrazoGeral = 0

  for (const func of todosFuncionarios) {
    const regsTodos = registrosPorFunc.get(func.id) || []
    const tratTodos = tratamentosPorFunc.get(func.id) || []
    const ausTodas = ausenciasPorFunc.get(func.id) || []
    const ferTodas = feriasPorFunc.get(func.id) || []
    const histJornadas = histJornadasPorFunc.get(func.id) || []
    const lancamentosManuais = lancamentosManuaisPorFunc.get(func.id) || []

    // HOTFIX 07C.1 — corte pela data oficial de início do Banco de Horas:
    // a apuração automática só começa na competência da data oficial (max entre
    // a data configurada e a primeira competência com dados do colaborador).
    const competenciaInicioOficial = competenciaInicioBancoHoras(dataInicioBancoHoras)

    // Primeira competência com qualquer dado pertinente deste colaborador
    const competenciasCandidatas: string[] = [competenciaAlvo]
    for (const r of regsTodos) competenciasCandidatas.push(r.data_utc.slice(0, 7))
    for (const t of tratTodos)
      if (t.data_registro) competenciasCandidatas.push(t.data_registro.slice(0, 7))
    for (const a of ausTodas) competenciasCandidatas.push(a.data_inicio.slice(0, 7))
    for (const f of ferTodas) competenciasCandidatas.push(f.data_inicio.slice(0, 7))
    for (const l of lancamentosManuais)
      if (l.data_referencia) competenciasCandidatas.push(l.data_referencia.slice(0, 7))
    const primeiraComDados = competenciasCandidatas.filter(Boolean).sort()[0] || competenciaAlvo
    const competenciaInicio =
      competenciaInicioOficial && competenciaInicioOficial > primeiraComDados
        ? competenciaInicioOficial
        : primeiraComDados

    // Apuração mês a mês, da primeira competência com dados até a competência consultada
    const itensHistoricos: ExtratoItemBancoHoras[] = []
    let [anoCursor, mesCursor] = [
      parseInt(competenciaInicio.slice(0, 4), 10),
      parseInt(competenciaInicio.slice(5, 7), 10),
    ]

    // Limite de segurança: no máximo 60 competências (5 anos) de histórico por colaborador
    let mesesApurados = 0

    while (
      `${anoCursor}-${String(mesCursor).padStart(2, '0')}` <= competenciaAlvo &&
      mesesApurados < 60
    ) {
      const competencia = `${anoCursor}-${String(mesCursor).padStart(2, '0')}`
      const inicioCompetencia = `${competencia}-01`
      const ultimoDiaCompetencia = new Date(Date.UTC(anoCursor, mesCursor, 0)).getUTCDate()
      const fimCompetencia = `${competencia}-${String(ultimoDiaCompetencia).padStart(2, '0')}`

      const regsMes = regsTodos.filter((r) => r.data_utc.slice(0, 7) === competencia)
      const tratMes = tratTodos.filter((t) => (t.data_registro || '').slice(0, 7) === competencia)
      const ausMes = ausTodas.filter(
        (a) =>
          a.data_inicio.slice(0, 10) <= fimCompetencia &&
          (!a.data_fim || a.data_fim.slice(0, 10) >= inicioCompetencia),
      )
      const ferMes = ferTodas.filter(
        (f) =>
          f.data_inicio.slice(0, 10) <= fimCompetencia &&
          (f.data_fim || '').slice(0, 10) >= inicioCompetencia,
      )
      const lancMes = lancamentosManuais.filter(
        (l) => (l.data_referencia || '').slice(0, 7) === competencia,
      )

      const espelho = construirEspelhoMensal({
        ano: anoCursor,
        mes: mesCursor,
        jornadaAtual: func.expand?.jornada_atual || null,
        historicoJornadas: histJornadas,
        registrosMes: regsMes,
        tratamentosMes: tratMes,
        ausenciasMes: ausMes,
        feriasMes: ferMes,
        feriados: feriadosPorAno.get(anoCursor) || [],
      })

      const extratoMes = construirExtratoFuncionario({
        ano: anoCursor,
        mes: mesCursor,
        diasEspelho: espelho.dias,
        lancamentosManuais: lancMes,
        dataInicioISO: competencia === competenciaCorteOficial ? dataInicioBancoHoras : undefined,
      })

      // HOTFIX 07C.1 — competências ANTERIORES à data oficial não são apuradas
      // (sem débito de ausência/crédito), MAS movimentações GRAVADAS (pagamentos,
      // compensações, ajustes e estornos — origem ajuste_admin) dessas
      // competências continuam sendo exibidas: o corte é apenas sobre a
      // apuração automática, não sobre o extrato financeiro.
      const competenciaAnteriorAoCorte =
        !!competenciaInicioOficial && competencia < competenciaInicioOficial
      if (!competenciaAnteriorAoCorte) {
        itensHistoricos.push(...extratoMes)
      } else {
        itensHistoricos.push(...extratoMes.filter((item) => item.origem === 'ajuste_admin'))
      }

      // Avança para a competência seguinte
      mesCursor++
      if (mesCursor > 12) {
        mesCursor = 1
        anoCursor++
      }
      mesesApurados++
    }

    // Extrato acumulado completo (todas as competências até a data de corte),
    // com saldo corrente linha a linha — fonte lógica única de acumulação
    const extratoCompleto = recalcularSaldoAcumulado(itensHistoricos)

    // Calcular créditos e débitos do período a partir dos itens da competência consultada
    let creditosPeriodo = 0
    let debitosPeriodo = 0
    let atrasosCount = 0
    let saldoAnteriorAcumulado = 0

    // Cláusula 8: créditos ainda em aberto (FIFO), separando vencidos (>6 meses,
    // a pagar como hora extra +50%) dos que ainda estão dentro do prazo
    const creditosAbertos = calcularCreditosAbertosBancoHoras(extratoCompleto, hojeISOBrasil())

    // extratoCompleto vem do MAIS RECENTE para o mais antigo: o "Saldo Anterior" é
    // o saldo acumulado do ÚLTIMO item (cronologicamente) antes do início da
    // competência consultada — ou seja, o primeiro item encontrado na varredura.
    let saldoAnteriorDefinido = false
    for (const item of extratoCompleto) {
      if (item.data < startStr) {
        if (!saldoAnteriorDefinido) {
          saldoAnteriorAcumulado = item.saldoAcumuladoMinutos ?? 0
          saldoAnteriorDefinido = true
        }
        continue
      }
      if (item.data <= endStr) {
        if (item.tipo === 'credito') {
          creditosPeriodo += item.minutos
        } else if (item.tipo === 'debito') {
          debitosPeriodo += item.minutos
        }
        if (item.origem === 'atraso_tolerancia') {
          atrasosCount++
        }
      }
    }

    // Saldo acumulado histórico total: última linha do extrato acumulado
    // (por construção, todos os itens são anteriores ou iguais à data de corte)
    const saldoHistoricoTotal =
      extratoCompleto.length > 0 ? extratoCompleto[0].saldoAcumuladoMinutos || 0 : 0

    const saldoPeriodo = creditosPeriodo - debitosPeriodo

    if (func.situacao !== 'desligado') {
      totalCreditosMinutosGeral += creditosPeriodo
      totalDebitosMinutosGeral += debitosPeriodo
      totalAbertosVencidosGeral += creditosAbertos.minutosAbertosVencidos
      totalAbertosNoPrazoGeral += creditosAbertos.minutosAbertosNoPrazo
      if (saldoHistoricoTotal < 0) {
        funcionariosNegativos++
      }
    }

    listaFuncionariosResumo.push({
      funcionario: func,
      matricula: func.matricula || '---',
      nome: func.nome,
      departamentoNome: func.expand?.departamento?.nome || 'Não definido',
      cargoNome: func.expand?.cargo?.nome || 'Não definido',
      jornadaNome: func.expand?.jornada_atual?.nome || 'Padrão CLT',
      situacao: func.situacao || 'ativo',
      regimeHorasExcedentes: (func as unknown as Record<string, unknown>)
        .regime_horas_excedentes as 'banco_horas_acumulativo' | 'pagamento_mensal' | undefined,
      creditosPeriodoMinutos: creditosPeriodo,
      creditosPeriodoFormatado: `+${minutesToTimeString(creditosPeriodo)}`,
      debitosPeriodoMinutos: debitosPeriodo,
      debitosPeriodoFormatado: `-${minutesToTimeString(debitosPeriodo)}`,
      saldoPeriodoMinutos: saldoPeriodo,
      saldoPeriodoFormatado: minutesToSignedString(saldoPeriodo),
      saldoAnteriorAcumuladoMinutos: saldoAnteriorAcumulado,
      saldoAnteriorAcumuladoFormatado: minutesToSignedString(saldoAnteriorAcumulado),
      saldoTotalMinutos: saldoHistoricoTotal,
      saldoTotalFormatado: minutesToSignedString(saldoHistoricoTotal),
      totalAtrasosPeriodo: atrasosCount,
      extrato: extratoCompleto,
      creditosAbertosMinutosNoPrazo: creditosAbertos.minutosAbertosNoPrazo,
      creditosAbertosMinutosVencidos: creditosAbertos.minutosAbertosVencidos,
      creditosAbertosMinutosVencidosFormatado: minutesToTimeString(
        creditosAbertos.minutosAbertosVencidos,
      ),
      creditosAbertos: creditosAbertos.creditos,
    })
  }

  const saldoGeralEmpresa = totalCreditosMinutosGeral - totalDebitosMinutosGeral
  const totalAtivos = todosFuncionarios.filter((f) => f.situacao !== 'desligado').length

  return {
    ano,
    mes,
    funcionarios: listaFuncionariosResumo,
    totalCreditosMinutos: totalCreditosMinutosGeral,
    totalCreditosFormatado: `+${minutesToHoursText(totalCreditosMinutosGeral)}`,
    totalDebitosMinutos: totalDebitosMinutosGeral,
    totalDebitosFormatado: `-${minutesToHoursText(totalDebitosMinutosGeral)}`,
    saldoGeralEmpresaMinutos: saldoGeralEmpresa,
    saldoGeralEmpresaFormatado: minutesToSignedString(saldoGeralEmpresa),
    funcionariosSaldoNegativoCount: funcionariosNegativos,
    totalFuncionariosAtivos: totalAtivos,
    totalCreditosAbertosVencidosMinutos: totalAbertosVencidosGeral,
    totalCreditosAbertosVencidosFormatado: minutesToTimeString(totalAbertosVencidosGeral),
    totalCreditosAbertosNoPrazoMinutos: totalAbertosNoPrazoGeral,
    totalCreditosAbertosNoPrazoFormatado: minutesToTimeString(totalAbertosNoPrazoGeral),
  }
}

/**
 * Constrói a lista detalhada lançamento a lançamento do banco de horas de um colaborador,
 * unificando:
 * 1. Crédito por trabalho pós-saída prevista da jornada
 * 2. Crédito por trabalho integral em dia de folga / DSR
 * 3. Ocorrências de atraso acima da tolerância de 10 min (débito/ocorrência)
 * 4. Faltas de marcação integral em dia útil de trabalho previsto
 * 5. Lançamentos manuais auditados registrados pelo RH/admin na tabela `banco_horas`
 *
 * Calcula o saldo corrente acumulado cronológico (fonte lógica única:
 * recalcularSaldoAcumulado) e devolve o extrato do mais recente para o mais antigo.
 */
export function construirExtratoFuncionario(params: {
  ano: number
  mes: number
  diasEspelho: DiaEspelhoCalculado[]
  lancamentosManuais: BancoHorasLancamento[]
  /**
   * HOTFIX 07C.1 — data oficial de início do Banco de Horas (AAAA-MM-DD).
   * Informada APENAS na competência de início: dias ANTERIORES a ela dentro
   * desse mês são "sem controle" — nenhum débito de ausência, nenhum crédito.
   * Dias a partir dela seguem o cálculo normal.
   */
  dataInicioISO?: string
}): ExtratoItemBancoHoras[] {
  const { diasEspelho, lancamentosManuais, dataInicioISO } = params
  const itens: ExtratoItemBancoHoras[] = []

  // 1. Processa os dias do espelho de ponto da competência
  for (const dia of diasEspelho) {
    // HOTFIX 07C.1 — dia anterior à data oficial de início: período "sem controle".
    // Não gera débito (nem falta, atraso ou variação) e não gera crédito.
    if (dataInicioISO && dia.data < dataInicioISO) continue
    // Crédito pós-saída, antecipação >= 30min ou dia de folga
    if (dia.horasBancoCreditoMinutos > 0) {
      const ehFolga = dia.ehDiaFolga || dia.ehFeriado
      const temPosSaida = (dia.horasBancoCreditoPosSaidaMinutos || 0) > 0
      const temAntecipacao = (dia.horasBancoCreditoAntecipacaoMinutos || 0) > 0

      if (ehFolga) {
        itens.push({
          id: `espelho-cred-folga-${dia.data}`,
          data: dia.data,
          tipo: 'credito',
          minutos: dia.horasBancoCreditoMinutos,
          horasFormatadas: `+${minutesToTimeString(dia.horasBancoCreditoMinutos)}`,
          origem: 'dia_folga',
          origemLabel: dia.ehFeriado ? 'Feriado trabalhado' : 'Dia de folga / DSR',
          descricao: dia.ehFeriado
            ? `Trabalho em feriado (${dia.feriadoDescricao || 'Feriado'}) - crédito integral`
            : `Trabalho integral em dia de folga (${minutesToHoursText(dia.horasBancoCreditoMinutos)})`,
        })
      } else if (temPosSaida && temAntecipacao) {
        // Se houve ambos no mesmo dia, decompõe em 2 lançamentos auditáveis ou detalha com clareza
        itens.push({
          id: `espelho-cred-ant-${dia.data}`,
          data: dia.data,
          tipo: 'credito',
          minutos: dia.horasBancoCreditoAntecipacaoMinutos!,
          horasFormatadas: `+${minutesToTimeString(dia.horasBancoCreditoAntecipacaoMinutos!)}`,
          origem: 'antecipacao_entrada',
          origemLabel: 'antecipação ≥30min',
          descricao: `Crédito por chegada com antecedência ≥30m antes do previsto (${dia.horarioPrevistoFormatado})`,
        })
        itens.push({
          id: `espelho-cred-pos-${dia.data}`,
          data: dia.data,
          tipo: 'credito',
          minutos: dia.horasBancoCreditoPosSaidaMinutos!,
          horasFormatadas: `+${minutesToTimeString(dia.horasBancoCreditoPosSaidaMinutos!)}`,
          origem: 'trabalho_pos_saida',
          origemLabel: 'Trabalho após saída prevista',
          descricao: `Crédito por horas trabalhadas após o horário previsto (${dia.horarioPrevistoFormatado})`,
        })
      } else if (temAntecipacao) {
        itens.push({
          id: `espelho-cred-ant-${dia.data}`,
          data: dia.data,
          tipo: 'credito',
          minutos: dia.horasBancoCreditoMinutos,
          horasFormatadas: `+${minutesToTimeString(dia.horasBancoCreditoMinutos)}`,
          origem: 'antecipacao_entrada',
          origemLabel: 'antecipação ≥30min',
          descricao: `Crédito por chegada com antecedência ≥30m antes do previsto (${dia.horarioPrevistoFormatado})`,
        })
      } else {
        itens.push({
          id: `espelho-cred-${dia.data}`,
          data: dia.data,
          tipo: 'credito',
          minutos: dia.horasBancoCreditoMinutos,
          horasFormatadas: `+${minutesToTimeString(dia.horasBancoCreditoMinutos)}`,
          origem: 'trabalho_pos_saida',
          origemLabel: 'Trabalho após saída prevista',
          descricao: `Crédito por horas trabalhadas após o horário previsto (${dia.horarioPrevistoFormatado})`,
        })
      }
    }

    // Débitos ou atrasos
    if (dia.horasBancoDebitoMinutos > 0) {
      const ehAtraso = dia.atrasoMinutos > 0
      const temVariacaoMarcacao = dia.ocorrencias.some((o) => o.tipo === 'variacao_marcacao')
      const descrAtraso = dia.ocorrencias.find((o) => o.tipo === 'atraso')?.descricao
      const descrVariacao = dia.ocorrencias.find((o) => o.tipo === 'variacao_marcacao')?.descricao
      const descrAusencia = dia.ocorrencias.find((o) => o.tipo === 'ausencia')?.descricao

      itens.push({
        id: `espelho-deb-${dia.data}`,
        data: dia.data,
        tipo: 'debito',
        minutos: dia.horasBancoDebitoMinutos,
        horasFormatadas: `-${minutesToTimeString(dia.horasBancoDebitoMinutos)}`,
        origem: ehAtraso
          ? 'atraso_tolerancia'
          : temVariacaoMarcacao
            ? 'variacoes_marcacoes'
            : 'falta_injustificada',
        origemLabel: ehAtraso
          ? 'Atraso excedente (>10m)'
          : temVariacaoMarcacao
            ? 'Variação de marcação (art. 58 §1º)'
            : 'Ausência sem marcação',
        descricao:
          descrAtraso ||
          descrVariacao ||
          descrAusencia ||
          (ehAtraso ? `Atraso na entrada excedendo a tolerância` : `Ausência no dia de trabalho`),
        atrasoOcorrencia: ehAtraso
          ? descrAtraso || `Atraso de ${dia.atrasoMinutos} minutos registrado no ponto`
          : undefined,
      })
    }
  }

  // 2. Lançamentos persistidos no PocketBase — tratamento EXPLÍCITO por tipo de
  //    movimentação (NUNCA "tudo que não é débito é crédito"):
  //    - credito                        → + (crédito do banco)
  //    - ajuste_manual > 0              → + (crédito manual RH)
  //    - estorno                        → + (devolve saldo de pagamento estornado)
  //    - debito                         → − (baixa de horas)
  //    - pagamento_folha                → − (confirmação de pagamento em folha)
  //    - compensacao                    → − (compensação 1:1 acordada)
  //    - ajuste_manual < 0              → − (baixa manual RH)
  for (const manual of lancamentosManuais) {
    const dataRefStr = manual.data_referencia ? manual.data_referencia.slice(0, 10) : ''
    const minutosAbs = Math.abs(manual.minutos)
    let tipo: 'credito' | 'debito'
    if (manual.tipo === 'credito') {
      tipo = 'credito'
    } else if (manual.tipo === 'estorno') {
      tipo = 'credito'
    } else if (manual.tipo === 'pagamento_folha') {
      tipo = 'debito'
    } else if (manual.tipo === 'compensacao') {
      tipo = 'debito'
    } else if (manual.tipo === 'debito') {
      tipo = 'debito'
    } else {
      // ajuste_manual: assume o sinal do próprio valor
      tipo = manual.minutos < 0 ? 'debito' : 'credito'
    }
    const resp =
      manual.expand?.usuario_responsavel?.nome ||
      manual.expand?.usuario_responsavel?.name ||
      'RH / Admin'

    const ehEstornado = !!manual.pagamento_estornado_id
    const origemLabel =
      manual.tipo === 'pagamento_folha'
        ? ehEstornado
          ? 'Pagamento em folha (ESTORNADO)'
          : 'Pagamento em folha'
        : manual.tipo === 'compensacao'
          ? 'Compensação 1:1'
          : manual.tipo === 'estorno'
            ? 'Estorno de pagamento'
            : manual.tipo === 'ajuste_manual'
              ? 'Ajuste manual RH'
              : manual.tipo === 'debito'
                ? 'Pagamento / Baixa de horas'
                : 'Crédito manual RH'

    let descricao = manual.motivo || 'Lançamento manual efetuado pelo administrador'
    if (manual.tipo === 'pagamento_folha' && manual.referencia_holerite) {
      descricao += ` · Ref. holerite: ${manual.referencia_holerite}`
    }
    if (ehEstornado) {
      descricao += ' · PAGAMENTO ESTORNADO (registro preservado)'
    }
    if (manual.tipo === 'pagamento_folha' && manual.valor_pago && manual.valor_pago > 0) {
      descricao += ` · Valor pago R$ ${manual.valor_pago.toFixed(2).replace('.', ',')}`
    }
    if (manual.tipo === 'pagamento_folha' && manual.data_confirmacao_folha) {
      const dt = manual.data_confirmacao_folha.slice(0, 10)
      if (dt !== dataRefStr) {
        descricao += ` · Confirmado em folha em ${dt.split('-').reverse().join('/')}`
      }
    }

    itens.push({
      id: manual.id,
      bancoHorasId: manual.id,
      tipoLancamento: manual.tipo,
      estornado: ehEstornado,
      data: dataRefStr,
      tipo,
      minutos: minutosAbs,
      horasFormatadas:
        tipo === 'debito'
          ? `-${minutesToTimeString(minutosAbs)}`
          : `+${minutesToTimeString(minutosAbs)}`,
      origem: 'ajuste_admin',
      origemLabel,
      descricao,
      responsavelNome: resp,
    })
  }

  // Cláusula 8: todo crédito recebe a data-limite de compensação (geração + 6 meses)
  for (const item of itens) {
    if (item.tipo === 'credito' && item.data) {
      item.dataLimiteCompensacao = adicionarMesesISOData(item.data, 6)
    }
  }

  // Saldo acumulado cronológico — fonte lógica única (retorna do mais recente ao mais antigo)
  return recalcularSaldoAcumulado(itens)
}

/**
 * Gera conteúdo CSV no padrão pt-BR com BOM para Excel (separador ";")
 */
export function gerarCsvBancoHoras(
  relatorio: RelatorioBancoHorasGeral,
  funcionarios: FuncionarioBancoHorasResumo[],
): string {
  const MESES = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ]
  const linhas: string[][] = [
    ['MH MIXX — AÇAÍ E FRUTAS CONGELADAS'],
    ['RELATÓRIO DE BANCO DE HORAS - CONSOLIDADO'],
    ['Competência:', `${MESES[relatorio.mes - 1]}/${relatorio.ano}`],
    [
      'Data de Emissão:',
      new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'medium',
      }).format(new Date()),
    ],
    [],
    ['RESUMO GERAL DA EMPRESA'],
    ['Total de Créditos do Período:', relatorio.totalCreditosFormatado],
    ['Total de Débitos do Período:', relatorio.totalDebitosFormatado],
    ['Saldo Geral da Empresa:', relatorio.saldoGeralEmpresaFormatado],
    ['Funcionários com Saldo Negativo:', String(relatorio.funcionariosSaldoNegativoCount)],
    ['Total de Funcionários Ativos:', String(relatorio.totalFuncionariosAtivos)],
    [],
    [
      'Matrícula',
      'Colaborador',
      'Departamento',
      'Cargo',
      'Jornada',
      'Situação',
      'Créditos do Período',
      'Débitos do Período',
      'Saldo do Período',
      `Saldo Acumulado até ${MESES[relatorio.mes - 1]}/${relatorio.ano}`,
      `Saldo Anterior (antes de ${MESES[relatorio.mes - 1]}/${relatorio.ano})`,
      'Atrasos (>10m)',
    ],
  ]

  for (const f of funcionarios) {
    linhas.push([
      f.matricula,
      f.nome,
      f.departamentoNome,
      f.cargoNome,
      f.jornadaNome,
      f.situacao === 'ativo'
        ? 'Ativo'
        : f.situacao === 'em_ferias'
          ? 'Em Férias'
          : f.situacao === 'afastado'
            ? 'Afastado'
            : 'Desligado',
      f.creditosPeriodoFormatado,
      f.debitosPeriodoFormatado,
      f.saldoPeriodoFormatado,
      f.saldoTotalFormatado,
      f.saldoAnteriorAcumuladoFormatado || '+00:00',
      String(f.totalAtrasosPeriodo),
    ])
  }

  // BOM UTF-8 + separador ';'
  const csvContent =
    '\uFEFF' +
    linhas
      .map((row) => row.map((cell) => `"${(cell || '').replace(/"/g, '""')}"`).join(';'))
      .join('\r\n')

  return csvContent
}

/**
 * Cláusula 8: acrescenta meses a uma data ISO (YYYY-MM-DD), ajustando ao último dia do mês destino.
 * Usada para calcular a data-limite de compensação de cada crédito (geração + 6 meses).
 */
export function adicionarMesesISOData(dataISO: string, meses: number): string {
  const base = dataISO.slice(0, 10)
  const partes = base.split('-')
  const ano = parseInt(partes[0], 10)
  const mes = parseInt(partes[1], 10)
  const dia = parseInt(partes[2], 10)
  if (isNaN(ano) || isNaN(mes) || isNaN(dia)) return base

  const totalMeses = mes - 1 + meses
  const anoDestino = ano + Math.floor(totalMeses / 12)
  const mesDestino = (totalMeses % 12) + 1
  const ultimoDiaDestino = new Date(Date.UTC(anoDestino, mesDestino, 0)).getUTCDate()
  const diaDestino = Math.min(dia, ultimoDiaDestino)

  return `${anoDestino}-${String(mesDestino).padStart(2, '0')}-${String(diaDestino).padStart(2, '0')}`
}

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo */
export function hojeISOBrasil(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** Diferença em dias entre duas datas ISO (YYYY-MM-DD): fim - início */
export function diasEntreISO(inicioISO: string, fimISO: string): number {
  const p1 = inicioISO.split('-')
  const p2 = fimISO.split('-')
  const a1 = parseInt(p1[0], 10)
  const m1 = parseInt(p1[1], 10)
  const d1 = parseInt(p1[2], 10)
  const a2 = parseInt(p2[0], 10)
  const m2 = parseInt(p2[1], 10)
  const d2 = parseInt(p2[2], 10)
  if ([a1, m1, d1, a2, m2, d2].some((v) => isNaN(v))) return 0
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000)
}

export interface CreditoAbertoBancoHoras {
  id: string
  dataGeracao: string
  dataLimite: string
  origemLabel: string
  minutosGerados: number
  minutosCompensados: number
  minutosAbertos: number
  vencido: boolean
  diasRestantes: number // negativo quando vencido
}

export interface ResumoCreditosAbertos {
  creditos: CreditoAbertoBancoHoras[]
  minutosAbertosNoPrazo: number
  minutosAbertosVencidos: number
  proximoVencimentoDias?: number
}

/**
 * Cláusula 8: apura os créditos ainda em aberto aplicando FIFO —
 * cada débito (compensação) consome primeiro os créditos mais antigos.
 * Créditos cuja data-limite (geração + 6 meses) já passou ficam marcados como vencidos
 * (a pagar como hora extra com adicional mínimo de 50%).
 */
export function calcularCreditosAbertosBancoHoras(
  itens: ExtratoItemBancoHoras[],
  hojeISO?: string,
): ResumoCreditosAbertos {
  const hoje = hojeISO || hojeISOBrasil()

  const cronologicos = [...itens].sort((a, b) => {
    if (a.data !== b.data) return a.data.localeCompare(b.data)
    return a.id.localeCompare(b.id)
  })

  const filaCreditos: {
    id: string
    dataGeracao: string
    dataLimite: string
    origemLabel: string
    gerados: number
    restante: number
  }[] = []

  for (const item of cronologicos) {
    if (item.tipo === 'credito' && item.minutos > 0) {
      filaCreditos.push({
        id: item.id,
        dataGeracao: item.data,
        dataLimite: item.dataLimiteCompensacao || adicionarMesesISOData(item.data, 6),
        origemLabel: item.origemLabel,
        gerados: item.minutos,
        restante: item.minutos,
      })
    } else if (item.tipo === 'debito' && item.minutos > 0) {
      let restanteDebito = item.minutos
      for (const credito of filaCreditos) {
        if (restanteDebito <= 0) break
        if (credito.restante <= 0) continue
        const consumido = Math.min(credito.restante, restanteDebito)
        credito.restante -= consumido
        restanteDebito -= consumido
      }
    }
  }

  const creditos: CreditoAbertoBancoHoras[] = []
  let minutosNoPrazo = 0
  let minutosVencidos = 0
  let proximoVencimentoDias: number | undefined

  for (const credito of filaCreditos) {
    if (credito.restante <= 0) continue
    const vencido = credito.dataLimite < hoje
    const diasRestantes = diasEntreISO(hoje, credito.dataLimite)

    creditos.push({
      id: credito.id,
      dataGeracao: credito.dataGeracao,
      dataLimite: credito.dataLimite,
      origemLabel: credito.origemLabel,
      minutosGerados: credito.gerados,
      minutosCompensados: credito.gerados - credito.restante,
      minutosAbertos: credito.restante,
      vencido,
      diasRestantes,
    })

    if (vencido) {
      minutosVencidos += credito.restante
    } else {
      minutosNoPrazo += credito.restante
      if (proximoVencimentoDias === undefined || diasRestantes < proximoVencimentoDias) {
        proximoVencimentoDias = diasRestantes
      }
    }
  }

  creditos.sort((a, b) => a.dataGeracao.localeCompare(b.dataGeracao))

  return {
    creditos,
    minutosAbertosNoPrazo: minutosNoPrazo,
    minutosAbertosVencidos: minutosVencidos,
    proximoVencimentoDias,
  }
}
