import type {
  Ausencia,
  FechamentoFolha,
  Ferias,
  Funcionario,
  HistoricoJornada,
  Jornada,
  RegistroHorario,
  TratamentoPonto,
} from '@/types/rh'
import {
  construirEspelhoMensal,
  calcularPrevistoJornada,
  getDiaSemanaSigla,
  getHorarioDiaJornada,
  minutesToHoursText,
  getSPDateFromUtc,
  getSPTimeFromUtc,
} from '@/lib/calculoHoras'
import { espelhoPontoService, feriadosService, fechamentoFolhaService } from '@/services/rh'

/**
 * Serviço da CONFERÊNCIA DE PONTO (Etapa 2).
 * Varre uma competência e identifica inconsistências de marcação SEM alterar nada:
 * nenhuma função aqui grava dados — a gravação é feita pela tela via
 * fechamentoFolhaService.ajustarPonto() (tratamentos_ponto, originais imutáveis).
 */

export const TOLERANCIA_DIVERGENCIA_MIN = 15

export type TipoInconsistencia =
  | 'batidas_faltantes'
  | 'registro_incompleto'
  | 'ordem_invalida'
  | 'divergencia_jornada'

export type TipoMarcacao = 'entrada' | 'inicio_intervalo' | 'retorno_intervalo' | 'saida' | 'outro'

export type OpAjuste = 'manter' | 'incluir' | 'anular' | 'corrigir'

export interface AjusteOperacao {
  op: OpAjuste
  registroId?: string
  hora: string
  tipo_marcacao: TipoMarcacao
}

export interface MarcacaoOriginalItem {
  id: string
  hora: string
  anulado: boolean
  origem: string
}

export interface InconsistenciaItem {
  id: string
  funcionarioId: string
  funcionarioNome: string
  matricula: string
  data: string
  diaSemanaLabel: string
  tipo: TipoInconsistencia
  tipoLabel: string
  descricao: string
  previstoMinutos: number
  jornadaPrevistaTexto: string
  marcacoesOriginais: MarcacaoOriginalItem[]
  sugestao: string
  operacoesSugeridas: AjusteOperacao[]
}

export const TIPO_LABEL: Record<TipoInconsistencia, string> = {
  batidas_faltantes: 'Batidas faltantes',
  registro_incompleto: 'Registro incompleto',
  ordem_invalida: 'Batidas fora de ordem',
  divergencia_jornada: 'Divergência de jornada',
}

/** Resolve a jornada vigente do funcionário em uma data (histórico > jornada atual). */
export function resolverJornadaDoDia(
  jornadaAtual: Jornada | null,
  historicoJornadas: HistoricoJornada[],
  data: string,
): Jornada | null {
  const vigentes = (historicoJornadas || [])
    .filter(
      (h) =>
        h.jornada && h.data_inicio && h.data_inicio <= data && (!h.data_fim || h.data_fim >= data),
    )
    .sort((a, b) => (a.data_inicio < b.data_inicio ? 1 : -1))
  return vigentes[0]?.expand?.jornada || jornadaAtual || null
}

/** Data de hoje no fuso de São Paulo (YYYY-MM-DD). */
export function hojeISOBrasil(): string {
  return getSPDateFromUtc(new Date().toISOString())
}

/** Ausência (falta/atestado/afastamento) cobre a data? */
export function dataCobertaPorAusencia(data: string, ausencias: Ausencia[]): boolean {
  return (ausencias || []).some(
    (a) => a.data_inicio && a.data_inicio <= data && (a.data_fim || a.data_inicio) >= data,
  )
}

/** Férias (não canceladas) cobrem a data? */
export function dataCobertaPorFerias(data: string, ferias: Ferias[]): boolean {
  return (ferias || []).some(
    (f) =>
      f.status !== 'cancelada' &&
      f.data_inicio &&
      f.data_inicio <= data &&
      (f.data_fim || f.data_inicio) >= data,
  )
}

/** Infere o tipo de marcação pela posição na sequência do dia. */
export function inferirTipoMarcacao(indice: number, total: number): TipoMarcacao {
  if (total === 1) return indice === 0 ? 'entrada' : 'saida'
  if (indice === 0) return 'entrada'
  if (indice === total - 1) return 'saida'
  const meio = indice - 1
  const meios: TipoMarcacao[] =
    total === 3 ? ['inicio_intervalo'] : ['inicio_intervalo', 'retorno_intervalo']
  return meios[Math.min(meio, meios.length - 1)]
}

/** Lista de batidas válidas (ordem de gravação), excluindo as anuladas por tratamento. */
function registrosValidosDoDia(
  registros: RegistroHorario[],
  tratamentos: TratamentoPonto[],
  data: string,
) {
  const anulados = new Set(
    (tratamentos || [])
      .filter((t) => t.tipo === 'anulacao' && t.registro)
      .map((t) => t.registro as string),
  )
  return (registros || [])
    .filter((r) => r.data_utc === data && !anulados.has(r.id))
    .map((r) => ({
      id: r.id,
      // timestamp_utc é gravado em UTC pelo terminal: exibir/ordenar sempre em SP
      hora: r.timestamp_utc
        ? getSPTimeFromUtc(r.timestamp_utc)
        : (r.hora_utc || r.timestamp_utc || '').slice(0, 5),
    }))
    .filter((r) => /^\d{2}:\d{2}$/.test(r.hora))
}

/** Já existe tratamento de ajuste/justificativa gravado para este funcionário nesta data? */
function diaJaTratado(tratamentos: TratamentoPonto[], data: string): boolean {
  return (tratamentos || []).some(
    (t) =>
      t.data_registro === data &&
      (t.tipo === 'anulacao' || t.tipo === 'correcao' || t.tipo === 'justificativa'),
  )
}

function textoJornadaPrevista(horarios: ReturnType<typeof getHorarioDiaJornada>, previsto: number) {
  if (previsto <= 0) return 'Folga / sem jornada'
  const ent = horarios?.hora_entrada || '--:--'
  const sai = horarios?.hora_saida || '--:--'
  return `${ent} - ${sai} (${minutesToHoursText(previsto)})`
}

/**
 * Detecta inconsistências de um funcionário a partir dos dias já calculados
 * pelo motor do espelho (construirEspelhoMensal). Puramente de leitura.
 */
export function detectarInconsistencias(params: {
  funcionario: Funcionario
  dias: ReturnType<typeof construirEspelhoMensal>['dias']
  registros: RegistroHorario[]
  tratamentos: TratamentoPonto[]
  ausencias: Ausencia[]
  ferias: Ferias[]
  jornadaAtual: Jornada | null
  historicoJornadas: HistoricoJornada[]
  hojeISO?: string
}): InconsistenciaItem[] {
  const {
    funcionario,
    dias,
    registros,
    tratamentos,
    ausencias,
    ferias,
    jornadaAtual,
    historicoJornadas,
  } = params
  const hoje = params.hojeISO || hojeISOBrasil()
  const itens: InconsistenciaItem[] = []

  for (const dia of dias) {
    // Nunca aponta inconsistência em dia futuro ou já tratado (idempotência)
    if (dia.data > hoje) continue
    if (diaJaTratado(tratamentos, dia.data)) continue

    const jornadaDia = resolverJornadaDoDia(jornadaAtual, historicoJornadas, dia.data)
    const sigla = getDiaSemanaSigla(dia.data)
    const previsto = calcularPrevistoJornada(jornadaDia, sigla)
    const horariosDia = getHorarioDiaJornada(jornadaDia, sigla as never)

    const ativas = (dia.todasMarcacoes || []).filter(
      (m) => !m.anulado && m.origem !== 'intervalo_automatico',
    )
    const originais: MarcacaoOriginalItem[] = (dia.todasMarcacoes || [])
      .filter((m) => m.origem !== 'intervalo_automatico')
      .map((m) => ({
        id: m.id,
        hora: m.horario,
        anulado: Boolean(m.anulado),
        origem: m.origem,
      }))

    const base = {
      funcionarioId: funcionario.id,
      funcionarioNome: funcionario.nome,
      matricula: funcionario.matricula,
      data: dia.data,
      diaSemanaLabel: dia.diaSemanaLabel,
      previstoMinutos: previsto,
      jornadaPrevistaTexto: textoJornadaPrevista(horariosDia, previsto),
      marcacoesOriginais: originais,
    }
    const montarOperacoes = (
      horas: { hora: string; tipo_marcacao: TipoMarcacao }[],
      incluir: boolean,
    ) => {
      if (!incluir) {
        return ativas.map((m, i) => ({
          op: 'manter' as OpAjuste,
          registroId: m.id,
          hora: m.horario,
          tipo_marcacao: inferirTipoMarcacao(i, ativas.length),
        }))
      }
      return horas.map((h) => ({
        op: 'incluir' as OpAjuste,
        hora: h.hora,
        tipo_marcacao: h.tipo_marcacao,
      }))
    }

    // 1) Dia com jornada prevista e NENHUMA batida, sem ausência/férias/feriado cobrindo
    if (ativas.length === 0) {
      const coberto =
        dia.ehFeriado ||
        dia.ehDiaFolga ||
        previsto <= 0 ||
        dataCobertaPorAusencia(dia.data, ausencias) ||
        dataCobertaPorFerias(dia.data, ferias)
      if (coberto) continue
      itens.push({
        ...base,
        id: `${funcionario.id}|${dia.data}|batidas_faltantes`,
        tipo: 'batidas_faltantes',
        tipoLabel: TIPO_LABEL.batidas_faltantes,
        descricao: 'Dia com jornada prevista e nenhuma batida registrada no terminal.',
        sugestao:
          'Pré-preencher os horários contratuais do dia — REQUER validação humana: confirme ou corrija os horários reais antes de gravar. Não presuma presença.',
        operacoesSugeridas: montarOperacoes(
          [
            { hora: horariosDia?.hora_entrada || '08:00', tipo_marcacao: 'entrada' },
            { hora: horariosDia?.hora_saida || '17:00', tipo_marcacao: 'saida' },
          ],
          true,
        ),
      })
      continue
    }

    // 2) Batidas fora da ordem cronológica (usa a ordem original de gravação)
    const raw = registrosValidosDoDia(registros, tratamentos, dia.data)
    if (ativas.length >= 2 && raw.length >= 2) {
      const foraDeOrdem = raw.some((r, i) => i > 0 && r.hora < raw[i - 1].hora)
      if (foraDeOrdem) {
        itens.push({
          ...base,
          id: `${funcionario.id}|${dia.data}|ordem_invalida`,
          tipo: 'ordem_invalida',
          tipoLabel: TIPO_LABEL.ordem_invalida,
          descricao: `Sequência de batidas fora da ordem entrada → saída (${raw
            .map((r) => r.hora)
            .join(', ')}).`,
          sugestao:
            'Conferir cada batida: corrigir o horário incorreto ou anular a marcação indevida por registro complementar.',
          operacoesSugeridas: montarOperacoes([], false),
        })
        continue
      }
    }

    // 3) Número ímpar de batidas (registro incompleto)
    if (ativas.length % 2 === 1) {
      itens.push({
        ...base,
        id: `${funcionario.id}|${dia.data}|registro_incompleto`,
        tipo: 'registro_incompleto',
        tipoLabel: TIPO_LABEL.registro_incompleto,
        descricao: `Registro incompleto: ${ativas.length} batida(s) ativa(s) — número ímpar não fecha entrada → saída.`,
        sugestao:
          'Incluir a batida faltante (sugerida abaixo) ou anular a marcação excedente, conforme apuração do gestor.',
        operacoesSugeridas: [
          ...montarOperacoes([], false),
          {
            op: 'incluir' as OpAjuste,
            hora: horariosDia?.hora_saida || '17:00',
            tipo_marcacao: 'saida' as TipoMarcacao,
          },
        ],
      })
      continue
    }

    // 4) Divergência de jornada: pares completos, mas não fecha com o previsto
    const coberto =
      dataCobertaPorAusencia(dia.data, ausencias) || dataCobertaPorFerias(dia.data, ferias)
    if (
      previsto > 0 &&
      !dia.ehDiaFolga &&
      !dia.ehFeriado &&
      !coberto &&
      Math.abs(dia.diferencaMinutos) > TOLERANCIA_DIVERGENCIA_MIN
    ) {
      const sinal = dia.diferencaMinutos > 0 ? '+' : ''
      itens.push({
        ...base,
        id: `${funcionario.id}|${dia.data}|divergencia_jornada`,
        tipo: 'divergencia_jornada',
        tipoLabel: TIPO_LABEL.divergencia_jornada,
        descricao: `Marcações não fecham com a jornada do dia: previsto ${minutesToHoursText(
          previsto,
        )}, realizado ${minutesToHoursText(dia.realizadoMinutos)} (${sinal}${dia.diferencaMinutos} min).`,
        sugestao:
          'Conferir as batidas: corrigir horário incorreto, anular marcação indevida ou validar a divergência como hora extra/compensação.',
        operacoesSugeridas: montarOperacoes([], false),
      })
    }
  }

  return itens
}

/**
 * Varre a competência inteira (apenas funcionários com vínculo na competência,
 * incluindo desligados após o período) e devolve as inconsistências + status do fechamento.
 * NÃO grava nada.
 */
export async function carregarConferencia(
  ano: number,
  mes: number,
): Promise<{
  itens: InconsistenciaItem[]
  fechamento: FechamentoFolha | null
  funcionarios: Funcionario[]
}> {
  const [lote, feriadosList, fechamento] = await Promise.all([
    espelhoPontoService.getDadosEspelhoEmMassa(ano, mes, true),
    feriadosService.listByAno(ano, true).catch(() => []),
    fechamentoFolhaService.getStatus(ano, mes),
  ])

  const itens: InconsistenciaItem[] = []
  for (const func of lote.funcionarios) {
    const d = lote.dadosPorFuncionario.get(func.id)
    if (!d) continue
    const calc = construirEspelhoMensal({
      ano,
      mes,
      jornadaAtual: func.expand?.jornada_atual || null,
      historicoJornadas: d.historicoJornadas,
      registrosMes: d.registros,
      tratamentosMes: d.tratamentos,
      ausenciasMes: d.ausencias,
      feriasMes: d.ferias,
      feriados: feriadosList,
    })
    itens.push(
      ...detectarInconsistencias({
        funcionario: func,
        dias: calc.dias,
        registros: d.registros,
        tratamentos: d.tratamentos,
        ausencias: d.ausencias,
        ferias: d.ferias,
        jornadaAtual: func.expand?.jornada_atual || null,
        historicoJornadas: d.historicoJornadas,
      }),
    )
  }

  itens.sort((a, b) =>
    a.data === b.data
      ? a.funcionarioNome.localeCompare(b.funcionarioNome)
      : a.data < b.data
        ? -1
        : 1,
  )

  return { itens, fechamento, funcionarios: lote.funcionarios }
}
