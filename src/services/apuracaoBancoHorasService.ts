import pb from '@/lib/pocketbase/client'
import { espelhoPontoService, feriadosService, fechamentoFolhaService } from '@/services/rh'
import {
  construirEspelhoMensal,
  getHorarioDiaJornada,
  getSPDateFromUtc,
  timeStringToMinutes,
  type DiaEspelhoCalculado,
} from '@/lib/calculoHoras'
import type { DiaSemanaSigla } from '@/types/rh'
import { getDataInicioBancoHoras, competenciaInicioBancoHoras } from './bancoHorasRelatorioService'

/**
 * HOTFIX 07 — APURAÇÃO PERSISTIDA DO BANCO DE HORAS.
 * Reutiliza o motor oficial do espelho (construirEspelhoMensal) para calcular a
 * PRÉVIA de créditos/débitos de uma competência e grava via hook backend
 * `rh_banco_horas_apurar.js` (rota apurar-competencia), que é idempotente:
 * substitui APENAS os lançamentos automáticos do funcionário+competência,
 * preservando pagamentos, compensações, ajustes manuais e estornos.
 *
 * HOTFIX 08B.1 — ALINHAMENTO COM AS PROTEÇÕES DO BACKEND (v0.0.87):
 * o hook valida e RECUSA dias futuros (400), jornada em andamento (409),
 * marcações incompletas (409), dia anterior ao início oficial (400) e
 * competência fechada (409). Este serviço NÃO envia nada que o backend recuse:
 *   - dia futuro e dia anterior ao início oficial ficam fora da prévia;
 *   - jornada em andamento hoje é PENDÊNCIA explícita (o motor zera os valores,
 *     logo a ocorrência não bastaria para sinalizar);
 *   - marcação incompleta é PENDÊNCIA e não gera movimento definitivo;
 *   - falta REAL (ausência sem atestado/abono) segue como DÉBITO oficial do
 *     motor — não é confundida com marcação incompleta;
 *   - colaborador com regime `pagamento_mensal` não acumula banco (Hotfix 04)
 *     e fica fora da apuração persistida;
 *   - erros do backend chegam ao chamador com a mensagem real (response.error).
 */

export interface DiaPendenteApuracao {
  data: string // YYYY-MM-DD
  descricao: string
}

export interface DiaLancamentoApuracao {
  data_referencia: string // YYYY-MM-DD
  minutos_credito: number
  minutos_debito: number
}

export interface PreviaApuracaoFuncionario {
  funcionarioId: string
  nome: string
  matricula: string
  jornadaNome: string
  previstoMinutos: number
  realizadoMinutos: number
  diferencaBrutaMinutos: number // realizado − previsto
  creditosMinutos: number // créditos oficiais apurados
  debitosMinutos: number // débitos oficiais apurados
  saldoLiquidoMinutos: number // créditos − débitos (saldo oficial da competência)
  diasPendentes: DiaPendenteApuracao[]
  diasParaGravar: DiaLancamentoApuracao[]
}

export interface PreviaApuracaoResultado {
  competenciaAberta: boolean
  itens: PreviaApuracaoFuncionario[]
}

/** Data de hoje (AAAA-MM-DD) no fuso de São Paulo. */
function hojeISOBrasil(): string {
  return getSPDateFromUtc(new Date().toISOString())
}

/**
 * HOTFIX 08B.1 — Hora corrente no fuso America/Sao_Paulo (minutos desde 00:00).
 * Réplica do relógio do motor (agoraMinutosSaoPaulo, interno em calculoHoras.ts)
 * para detectar jornada em andamento — não é fórmula nova, é o relógio oficial.
 */
function agoraMinutosSaoPaulo(): number {
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    const [h, m] = fmt
      .format(new Date())
      .split(':')
      .map((v) => parseInt(v, 10))
    return (h % 24) * 60 + m
  } catch {
    const d = new Date()
    return (d.getUTCHours() * 60 + d.getUTCMinutes() + 180) % 1440
  }
}

/**
 * Agrega os dias calculados pelo motor em uma prévia de apuração.
 *
 * HOTFIX 08B.1 — contratos com o backend homologado:
 *   - REQUISITO 1: dia FUTURO nunca entra (nem pendência, nem movimento);
 *   - REQUISITO 2: jornada EM ANDAMENTO hoje (fim previsto ainda não alcançado)
 *     é PENDÊNCIA explícita — réplica do relógio de jornadaDoDiaConcluida
 *     (totaisRodapeEspelho/07C.8D.1) usando os campos públicos do dia calculado;
 *   - REQUISITO 3: marcação incompleta é PENDÊNCIA, sem movimento definitivo;
 *   - REQUISITO 5: FALTA REAL (dia de trabalho sem batida e sem ausência/atestado
 *     justificado) segue como DÉBITO oficial do motor — ocorrência 'ausencia'
 *     não é confundida com 'marcacao_incompleta'.
 */
export function agregarPreviaDeDias(
  dias: DiaEspelhoCalculado[],
  hojeISO?: string,
  /**
   * HOTFIX 07C.1 — data oficial de início do Banco de Horas (AAAA-MM-DD).
   * Dias ANTERIORES a ela são "sem controle": não geram débito de ausência nem
   * crédito e não entram na prévia (nem como pendentes).
   */
  dataInicioISO?: string,
): Pick<
  PreviaApuracaoFuncionario,
  | 'previstoMinutos'
  | 'realizadoMinutos'
  | 'diferencaBrutaMinutos'
  | 'creditosMinutos'
  | 'debitosMinutos'
  | 'saldoLiquidoMinutos'
  | 'diasPendentes'
  | 'diasParaGravar'
> {
  const hoje = hojeISO || hojeISOBrasil()
  let previstoMinutos = 0
  let realizadoMinutos = 0
  let creditosMinutos = 0
  let debitosMinutos = 0
  const diasPendentes: DiaPendenteApuracao[] = []
  const diasParaGravar: DiaLancamentoApuracao[] = []

  for (const dia of dias) {
    // HOTFIX 07C.1 — dia anterior à data oficial de início: sem controle.
    if (dataInicioISO && dia.data < dataInicioISO) continue
    // REQUISITO 1 — dia futuro: nunca falta, nunca débito, nunca movimento.
    if (dia.data > hoje) continue

    const ocorrenciasDia = dia.ocorrencias || []

    // REQUISITO 2 — jornada em andamento HOJE: guarda pelo relógio oficial de SP
    // (réplica de jornadaDoDiaConcluida — 07C.8D.1, campos públicos do dia).
    // O motor zera crédito/débito nesses dias, mas sem esta guarda o dia hoje
    // passaria silenciosamente como "sem pendência" e o backend recusaria com 409.
    let jornadaEmAndamento = false
    if (dia.data === hoje) {
      const horario = dia.jornadaPrevista
        ? getHorarioDiaJornada(dia.jornadaPrevista, dia.diaSemana as DiaSemanaSigla)
        : null
      const travaRelogio =
        horario && horario.ativo && horario.hora_saida
          ? (() => {
              const validas = (dia.todasMarcacoes || []).filter(
                (m) => !m.anulado && m.tipo !== 'avulsa',
              )
              const bateuIntervalo = validas.some((m) => m.tipo === 'inicio_intervalo')
              const bateuRetorno = validas.some((m) => m.tipo === 'retorno_intervalo')
              // Intervalo batido sem retorno: o dia ainda tem o pós-intervalo
              // pela frente (limite passa a ser o retorno previsto do intervalo).
              const limite =
                bateuIntervalo && !bateuRetorno && horario.hora_retorno_intervalo
                  ? horario.hora_retorno_intervalo
                  : horario.hora_saida
              return agoraMinutosSaoPaulo() < timeStringToMinutes(limite)
            })()
          : false
      // Relógio antes do fim previsto => em andamento; relógio já passou, mas a
      // sequência de marcações não fecha a jornada (sem 'saida' após o último
      // 'retorno_intervalo' / sem 'saida' em posição ímpar) => também pendente,
      // pois o backend exige ao menos 2 marcações com a última após a primeira.
      // REQUISITO 5 — dia de trabalho SEM NENHUMA marcação e relógio já após a
      // saída prevista NÃO é "em andamento": o motor já o classificou (falta
      // real com débito integral, ocorrência 'ausencia') e o débito oficial
      // segue para gravação — não é confundido com marcação incompleta.
      if (travaRelogio) {
        jornadaEmAndamento = true
      } else if (!dia.ehDiaFolga && !dia.ehFeriado) {
        const validas = (dia.todasMarcacoes || []).filter((m) => !m.anulado && m.tipo !== 'avulsa')
        if (validas.length > 0) {
          const idxRetorno = validas.findIndex((m) => m.tipo === 'retorno_intervalo')
          const jornadaFormalmenteEncerrada =
            idxRetorno >= 0
              ? validas.some((m, i) => m.tipo === 'saida' && i > idxRetorno)
              : validas.some((m, i) => m.tipo === 'saida' && i % 2 === 1)
          if (!jornadaFormalmenteEncerrada) jornadaEmAndamento = true
        }
      }
    }

    // REQUISITO 3 — marcação incompleta (batida ímpar/sem saída): pendência,
    // sem crédito/débito definitivo baseado em horários inventados.
    const pendente =
      jornadaEmAndamento || ocorrenciasDia.some((o) => o.tipo === 'marcacao_incompleta')

    previstoMinutos += dia.previstoMinutos
    realizadoMinutos += dia.realizadoMinutos

    if (pendente) {
      diasPendentes.push({
        data: dia.data,
        descricao: jornadaEmAndamento
          ? 'Jornada do dia em andamento — a apuração definitiva aguarda o encerramento'
          : ocorrenciasDia.find((o) => o.tipo === 'marcacao_incompleta')?.descricao ||
            'Marcação incompleta',
      })
      continue
    }

    // REQUISITO 5 — falta real (dia de trabalho sem batida, sem ausência
    // justificada/atestado): o motor já computa o débito integral em
    // horasBancoDebitoMinutos — é gravado como débito oficial. Ausência COM
    // atestado/abono não gera débito no motor e chega aqui zerada.
    creditosMinutos += dia.horasBancoCreditoMinutos || 0
    debitosMinutos += dia.horasBancoDebitoMinutos || 0

    const credito = dia.horasBancoCreditoMinutos || 0
    const debito = dia.horasBancoDebitoMinutos || 0
    if (credito > 0 || debito > 0) {
      diasParaGravar.push({
        data_referencia: dia.data,
        minutos_credito: credito,
        minutos_debito: debito,
      })
    }
  }

  return {
    previstoMinutos,
    realizadoMinutos,
    diferencaBrutaMinutos: realizadoMinutos - previstoMinutos,
    creditosMinutos,
    debitosMinutos,
    saldoLiquidoMinutos: creditosMinutos - debitosMinutos,
    diasPendentes,
    diasParaGravar,
  }
}

/**
 * Calcula a prévia da apuração da competência (sem gravar nada).
 * Se `funcionarioId` for informado, retorna apenas esse funcionário.
 * HOTFIX 08B.1 — REQUISITO 4: colaborador com regime `pagamento_mensal`
 * (Hotfix 04) não acumula banco de horas — início individual do controle.
 * Assinatura e campos de retorno preservados.
 */
export async function calcularPreviaApuracao(
  ano: number,
  mes: number,
  funcionarioId?: string,
): Promise<PreviaApuracaoResultado> {
  const [lote, feriadosList, fechamento] = await Promise.all([
    espelhoPontoService.getDadosEspelhoEmMassa(ano, mes, true),
    feriadosService.listByAno(ano, true).catch(() => []),
    fechamentoFolhaService.getStatus(ano, mes),
  ])

  const hoje = hojeISOBrasil()
  const itens: PreviaApuracaoFuncionario[] = []

  // HOTFIX 07C.1 — data oficial de início do Banco de Horas: competências
  // anteriores a ela não são apuradas (nenhum débito de ausência fictício).
  const dataInicioBH = await getDataInicioBancoHoras()
  const competenciaCorte = competenciaInicioBancoHoras(dataInicioBH)
  const competenciaAlvo = `${ano}-${String(mes).padStart(2, '0')}`

  for (const func of lote.funcionarios) {
    if (funcionarioId && func.id !== funcionarioId) continue
    // HOTFIX 08B.1 — REQUISITO 4: regime de pagamento mensal fica fora da
    // apuração persistida do banco (não acumula crédito nem débito de banco).
    if (func.regime_horas_excedentes === 'pagamento_mensal') continue
    const d = lote.dadosPorFuncionario.get(func.id)
    if (!d) continue

    if (competenciaCorte && competenciaAlvo < competenciaCorte) continue

    // REQUISITO 4 — início INDIVIDUAL do controle: nenhum dia anterior à
    // admissão do colaborador é apurado (evita débito de ausência fictício nos
    // dias anteriores à contratação dentro da competência de admissão).
    const admissaoISO = func.data_admissao?.slice(0, 10)
    const inicioIndividualISO =
      admissaoISO && /^\d{4}-\d{2}-\d{2}$/.test(admissaoISO) && admissaoISO > dataInicioBH
        ? admissaoISO
        : dataInicioBH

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

    const agg = agregarPreviaDeDias(calc.dias, hoje, inicioIndividualISO)
    itens.push({
      funcionarioId: func.id,
      nome: func.nome,
      matricula: func.matricula,
      jornadaNome: func.expand?.jornada_atual?.nome || '—',
      ...agg,
    })
  }

  return { competenciaAberta: !fechamento || fechamento.status !== 'fechado', itens }
}

export interface ResultadoGravacaoApuracao {
  funcionarios: number
  criados: number
  atualizados: number
  zerados: number
}

/**
 * Grava a apuração via hook backend (idempotente e transacional).
 * Aceita uma lista de prévias: um funcionário individual ou todos de uma vez.
 */
export async function gravarApuracao(
  ano: number,
  mes: number,
  itens: PreviaApuracaoFuncionario[],
): Promise<ResultadoGravacaoApuracao> {
  const total: ResultadoGravacaoApuracao = {
    funcionarios: itens.length,
    criados: 0,
    atualizados: 0,
    zerados: 0,
  }

  for (const item of itens) {
    let res: any
    try {
      res = await pb.send('/backend/v1/rh/banco-horas/apurar-competencia', {
        method: 'POST',
        body: {
          funcionario: item.funcionarioId,
          ano,
          mes,
          dias: item.diasParaGravar,
        },
      })
    } catch (err: unknown) {
      // HOTFIX 08B.1 — REQUISITO 6: propaga a mensagem real do backend até a
      // interface (ex.: "competência fechada", "jornada em andamento", "dia
      // futuro", "dia anterior ao início oficial do Banco de Horas").
      // pb.send devolve ClientResponseError: a resposta do hook fica em
      // `response` e o hook envia `{ error: "..." }` — mas alguns caminhos do
      // PocketBase embrulham a mensagem em `response.error.message` ou em
      // `err.message`; cobre os três antes do fallback genérico.
      const resp = (err as { response?: { error?: string | { message?: string } } })?.response
      const erroBruto = resp?.error
      const msgBackend =
        typeof erroBruto === 'string'
          ? erroBruto
          : (erroBruto as { message?: string } | undefined)?.message || ''
      const msg =
        msgBackend ||
        (err instanceof Error && err.message
          ? err.message
          : 'Falha na gravação da apuração no servidor.')
      console.error(`Erro ao gravar apuração no backend (${item.nome}):`, msg)
      throw new Error(msg)
    }
    total.criados += Number(res?.criados || 0)
    total.atualizados += Number(res?.atualizados || 0)
    total.zerados += Number(res?.zerados || 0)
  }

  return total
}
