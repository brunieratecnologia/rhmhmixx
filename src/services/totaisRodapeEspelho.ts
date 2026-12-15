/**
 * Totais do rodapé da folha de ponto (espelho impresso) — fontes únicas para o
 * PDF (src/services/pdfEspelhoPonto.ts) e para o rodapé de impressão do
 * EspelhoPonto (individual e em lote).
 *
 * HOTFIX 07C.8A — Apuração com CORTE TEMPORAL (data e hora atuais no fuso
 * America/Sao_Paulo):
 *   - Dias FUTUROS (data > hoje, fuso America/Sao_Paulo) NÃO entram na
 *     diferença bruta de horas, em créditos nem em débitos — continuam
 *     visíveis na folha apenas para planejamento;
 *   - A jornada do dia ATUAL EM ANDAMENTO (antes da saída prevista, ou ainda
 *     sem batida que a conclua) NÃO entra no saldo definitivo (sem crédito nem
 *     débito); quando a jornada do dia atual já está CONCLUÍDA, o dia é
 *     apurado normalmente;
 *   - Jornadas CONCLUÍDAS de dias passados são apuradas normalmente;
 *   - Folgas, feriados e abonos preservam os critérios existentes;
 *   - A PREVISÃO MENSAL COMPLETA do mês (planejamento) fica separada da
 *     previsão do período efetivamente apurado, em campos novos
 *     (previstoMensalMinutos / realizadoMensalMinutos), sem quebrar os
 *     consumidores existentes.
 *
 * Os valores são recalculados a partir dos PRÓPRIOS dias renderizados na folha
 * (DiaEspelhoCalculado), garantindo que:
 *   - Horas Previstas (do período apurado) = soma da carga prevista dos dias
 *     elegíveis (d.previstoMinutos);
 *   - Horas Realizadas = soma do realizado dos dias elegíveis
 *     (d.realizadoMinutos);
 *   - Saldo Líquido = Horas Realizadas − Horas Previstas do período apurado;
 *   - Crédito/Débito do Mês (Banco de Horas) = soma dos MOVIMENTOS AUTOMÁTICOS
 *     de jornada dos dias elegíveis (campos diários horasBancoCreditoMinutos /
 *     horasBancoDebitoMinutos já calculados pelo motor, com as tolerâncias
 *     aplicadas) — um mês pode ter crédito E débito ao mesmo tempo,
 *     independentemente do sinal da diferença bruta;
 *   - Saldo dos movimentos automáticos do mês = Crédito − Débito. NÃO confundir
 *     com o saldo final do extrato (que inclui pagamentos, compensações,
 *     ajustes manuais e estornos) — o acumulado NÃO é calculado aqui.
 *
 * Convenção de sinais do motor: os campos diários horasBancoCreditoMinutos e
 * horasBancoDebitoMinutos são MAGNITUDES ≥ 0 (o sinal é de EXIBIÇÃO — crédito
 * mostrado como +, débito mostrado como −, cf. horasBancoCreditoFormatado /
 * horasBancoDebitoFormatado no motor). Os totais abaixo preservam essa
 * convenção: creditoMesMinutos e debitoMesMinutos são sempre ≥ 0; o sinal só
 * aparece em saldoBancoMesMinutos (crédito − débito, pode ser negativo).
 *
 * O motor de cálculo (construirEspelhoMensal) NÃO é alterado — aqui é só leitura
 * dos dias já calculados.
 *
 * HOTFIX 07C.8C.3C — creditoMesMinutos deixa de ser derivado da diferença
 * bruta (que suprimia o crédito quando o saldo do período era negativo) e
 * passa a somar os campos diários do motor nos dias elegíveis; novos campos
 * debitoMesMinutos e saldoBancoMesMinutos.
 */
import type { DiaEspelhoCalculado } from '@/lib/calculoHoras'
import { getHorarioDiaJornada, timeStringToMinutes } from '@/lib/calculoHoras'
import type { DiaSemanaSigla } from '@/types/rh'

export interface TotaisRodape {
  /**
   * Carga prevista do período EFETIVAMENTE APURADO, em minutos (soma de
   * previstoMinutos apenas dos dias elegíveis: dias passados e dia atual
   * com jornada concluída).
   */
  previstoMinutos: number
  /** Horas realizadas do período apurado, em minutos (dias elegíveis). */
  realizadoMinutos: number
  /** Saldo líquido = realizado − previsto do período apurado. */
  saldoLiquidoMinutos: number
  /**
   * HOTFIX 07C.8C.3C — Crédito do mês (Banco de Horas): soma dos
   * MOVIMENTOS AUTOMÁTICOS de jornada (horasBancoCreditoMinutos) dos dias
   * elegíveis, como magnitude ≥ 0. Independente do sinal da diferença bruta.
   * NÃO inclui pagamentos, compensações, ajustes manuais ou estornos.
   */
  creditoMesMinutos: number
  /**
   * HOTFIX 07C.8C.3C — Débito do mês (Banco de Horas): soma dos
   * MOVIMENTOS AUTOMÁTICOS de jornada (horasBancoDebitoMinutos) dos dias
   * elegíveis, como magnitude ≥ 0 (exibido com sinal −).
   */
  debitoMesMinutos: number
  /**
   * HOTFIX 07C.8C.3C — Saldo dos movimentos automáticos de jornada do mês:
   * creditoMesMinutos − debitoMesMinutos (pode ser negativo). NÃO é o saldo
   * final/acumulado do extrato do Banco de Horas.
   */
  saldoBancoMesMinutos: number
  /** HOTFIX 07C.8A — Previsão mensal completa do mês (planejamento, todos os dias). */
  previstoMensalMinutos: number
  /** HOTFIX 07C.8A — Realizado total do mês (todos os dias com batidas). */
  realizadoMensalMinutos: number
}

/** Data de hoje no fuso America/Sao_Paulo (YYYY-MM-DD). */
function hojeISO(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

/** Hora atual no fuso America/Sao_Paulo, em minutos desde 00:00 (0–1439). */
function agoraMinutosSP(): number {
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
 * A jornada do dia atual está concluída?
 *
 * Regra (fonte principal = RELÓGIO atual no fuso America/Sao_Paulo, comparado
 * à saída prevista do dia; a batida de saída final confirma/encerra):
 *   - Folga/feriado: concluído quando há qualquer batida (trabalho em folga é
 *     apurável; folga sem batida não gera saldo);
 *   - Dia de trabalho EM ANDAMENTO (agora < fim previsto do dia): NÃO
 *     concluído — não gera saldo definitivo. Quando o intervalo foi batido mas
 *     o retorno ainda não, o fim efetivo do dia passa a ser o retorno previsto
 *     do intervalo;
 *   - Depois do fim previsto (agora >= limite): a sequência de marcações
 *     decide — existe 'saida' válida APÓS o último 'retorno_intervalo'
 *     ([ent, sai, ret, sai] fecha) ou 'saida' em posição ímpar sem intervalo
 *     ([ent, sai]) => concluída; sem saída registrada => apuração provisória
 *     do dia expirado entra como concluída.
 */
function jornadaDoDiaConcluida(d: DiaEspelhoCalculado, agoraMinutos: number): boolean {
  if (d.ehDiaFolga || d.ehFeriado) {
    return (d.realizadoMinutos || 0) > 0
  }

  // 1. Guarda pelo relógio: antes do fim previsto do dia a jornada está em andamento.
  const horario = d.jornadaPrevista
    ? getHorarioDiaJornada(d.jornadaPrevista, d.diaSemana as DiaSemanaSigla)
    : null
  if (horario && horario.ativo && horario.hora_saida) {
    const validasMarcacoes = (d.todasMarcacoes || []).filter(
      (m) => !m.anulado && m.tipo !== 'avulsa',
    )
    const bateuIntervalo = validasMarcacoes.some((m) => m.tipo === 'inicio_intervalo')
    const bateuRetorno = validasMarcacoes.some((m) => m.tipo === 'retorno_intervalo')
    // Intervalo batido sem retorno: o dia ainda tem o pós-intervalo pela frente.
    const limite =
      bateuIntervalo && !bateuRetorno && horario.hora_retorno_intervalo
        ? timeStringToMinutes(horario.hora_retorno_intervalo)
        : timeStringToMinutes(horario.hora_saida)
    if (agoraMinutos < limite) return false
  }

  // 2. Relógio passou do fim previsto (ou jornada sem horário definido):
  //    a sequência de marcações decide se a jornada foi formalmente encerrada.
  const validas = (d.todasMarcacoes || []).filter((m) => !m.anulado && m.tipo !== 'avulsa')
  const temSaida = validas.some((m) => m.tipo === 'saida')
  if (!temSaida) {
    // Dia expirado sem saída batida: apura provisoriamente (realizado < previsto
    // gera o débito real do dia — mesma leitura de um dia passado sem saída).
    return true
  }
  const idxRetorno = validas.findIndex((m) => m.tipo === 'retorno_intervalo')
  if (idxRetorno >= 0) {
    // Existe saída válida depois do retorno do intervalo => jornada encerrada.
    return validas.some((m, i) => m.tipo === 'saida' && i > idxRetorno)
  }
  // Sem intervalo na sequência: [ent, sai] já é uma jornada fechada;
  // qualquer 'saida' em posição ímpar (não é fim de intervalo) encerra.
  return validas.some((m, i) => m.tipo === 'saida' && i % 2 === 1)
}

/**
 * Dia elegível para a apuração definitiva do rodapé?
 *   - Passado (data < hoje): sempre elegível;
 *   - Hoje: elegível apenas com a jornada concluída;
 *   - Futuro: NUNCA elegível (fica só para planejamento).
 */
function diaElegivel(d: DiaEspelhoCalculado, hoje: string, agoraMinutos: number): boolean {
  if (d.data < hoje) return true
  if (d.data === hoje) return jornadaDoDiaConcluida(d, agoraMinutos)
  return false
}

/**
 * Deriva os totais do rodapé dos dias já calculados do espelho.
 * Aceita um resumo (ResumoEspelhoMensal) apenas como fallback quando não há dias.
 */
export function resumirTotaisRodape(
  dias: DiaEspelhoCalculado[],
  fallback?: { previstoTotalMinutos: number; realizadoTotalMinutos: number } | null,
): TotaisRodape {
  let previstoMinutos = 0
  let realizadoMinutos = 0
  let creditoMesMinutos = 0
  let debitoMesMinutos = 0
  let previstoMensalMinutos = 0
  let realizadoMensalMinutos = 0
  if (dias.length > 0) {
    const hoje = hojeISO()
    const agora = agoraMinutosSP()
    for (const d of dias) {
      previstoMensalMinutos += d.previstoMinutos || 0
      realizadoMensalMinutos += d.realizadoMinutos || 0
      if (!diaElegivel(d, hoje, agora)) continue
      previstoMinutos += d.previstoMinutos || 0
      realizadoMinutos += d.realizadoMinutos || 0
      // Campos diários do motor (magnitudes ≥ 0, tolerâncias já aplicadas):
      // apenas soma — a proteção de dias futuros/jornada em andamento já
      // garante 0/0 nesses dias.
      creditoMesMinutos += d.horasBancoCreditoMinutos || 0
      debitoMesMinutos += d.horasBancoDebitoMinutos || 0
    }
  } else if (fallback) {
    previstoMinutos = fallback.previstoTotalMinutos || 0
    realizadoMinutos = fallback.realizadoTotalMinutos || 0
    previstoMensalMinutos = previstoMinutos
    realizadoMensalMinutos = realizadoMinutos
  }
  const saldoLiquidoMinutos = realizadoMinutos - previstoMinutos
  const saldoBancoMesMinutos = creditoMesMinutos - debitoMesMinutos
  return {
    previstoMinutos,
    realizadoMinutos,
    saldoLiquidoMinutos,
    creditoMesMinutos,
    debitoMesMinutos,
    saldoBancoMesMinutos,
    previstoMensalMinutos,
    realizadoMensalMinutos,
  }
}
