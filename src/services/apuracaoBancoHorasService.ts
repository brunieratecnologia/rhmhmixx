import pb from '@/lib/pocketbase/client'
import { espelhoPontoService, feriadosService, fechamentoFolhaService } from '@/services/rh'
import {
  construirEspelhoMensal,
  getSPDateFromUtc,
  type DiaEspelhoCalculado,
} from '@/lib/calculoHoras'
import { getDataInicioBancoHoras, competenciaInicioBancoHoras } from './bancoHorasRelatorioService'

/**
 * HOTFIX 07 — APURAÇÃO PERSISTIDA DO BANCO DE HORAS.
 * Reutiliza o motor oficial do espelho (construirEspelhoMensal) para calcular a
 * PRÉVIA de créditos/débitos de uma competência e grava via hook backend
 * `rh_banco_horas_apurar.js` (rota apurar-competencia), que é idempotente:
 * substitui APENAS os lançamentos automáticos do funcionário+competência,
 * preservando pagamentos, compensações, ajustes manuais e estornos.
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
 * Agrega os dias calculados pelo motor em uma prévia de apuração.
 * Dias com marcação incompleta (batida ímpar) são PENDENTES: entram na contagem,
 * mas NÃO geram crédito/débito definitivo. Dias futuros (jornada em andamento)
 * não são apurados.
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
    // Jornada em andamento (dia futuro) nunca é falta nem débito definitivo
    if (dia.data > hoje) continue

    const pendente = (dia.ocorrencias || []).some((o) => o.tipo === 'marcacao_incompleta')

    previstoMinutos += dia.previstoMinutos
    realizadoMinutos += dia.realizadoMinutos

    if (pendente) {
      diasPendentes.push({
        data: dia.data,
        descricao:
          (dia.ocorrencias || []).find((o) => o.tipo === 'marcacao_incompleta')?.descricao ||
          'Marcação incompleta',
      })
      continue // sem crédito/débito definitivo baseado em horários inventados
    }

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
    const d = lote.dadosPorFuncionario.get(func.id)
    if (!d) continue

    if (competenciaCorte && competenciaAlvo < competenciaCorte) continue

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

    const agg = agregarPreviaDeDias(calc.dias, hoje, dataInicioBH)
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
      // HOTFIX 08 — propaga a mensagem do backend (ex.: competência fechada,
      // dia futuro, dia anterior ao início oficial) até a interface.
      const resp = (err as { response?: { error?: string } })?.response
      const msg =
        resp?.error ||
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
