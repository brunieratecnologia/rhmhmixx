/**
 * Totais do rodapé da folha de ponto (espelho impresso) — fontes únicas para o
 * PDF (src/services/pdfEspelhoPonto.ts) e para o rodapé de impressão do
 * EspelhoPonto (individual e em lote).
 *
 * Os valores são recalculados a partir dos PRÓPRIOS dias renderizados na folha
 * (DiaEspelhoCalculado), garantindo que:
 *   - Horas Previstas = soma da carga prevista dos dias (d.previstoMinutos);
 *   - Horas Realizadas = soma do realizado dos dias (d.realizadoMinutos);
 *   - Saldo Líquido = Horas Realizadas − Horas Previstas = soma das diferenças diárias;
 *   - Crédito do Mês existe apenas quando o saldo é positivo (saldo negativo não gera crédito).
 *
 * O motor de cálculo (construirEspelhoMensal) NÃO é alterado — aqui é só leitura
 * dos dias já calculados.
 */
import type { DiaEspelhoCalculado } from '@/lib/calculoHoras'

export interface TotaisRodape {
  /** Carga prevista do mês, em minutos (soma de previstoMinutos dos dias). */
  previstoMinutos: number
  /** Horas realizadas do mês, em minutos (soma de realizadoMinutos dos dias). */
  realizadoMinutos: number
  /** Saldo líquido = realizado − previsto (equivale à soma das diferenças diárias). */
  saldoLiquidoMinutos: number
  /** Crédito do mês: só existe com saldo positivo; 0 quando o saldo é negativo ou zero. */
  creditoMesMinutos: number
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
  if (dias.length > 0) {
    for (const d of dias) {
      previstoMinutos += d.previstoMinutos || 0
      realizadoMinutos += d.realizadoMinutos || 0
    }
  } else if (fallback) {
    previstoMinutos = fallback.previstoTotalMinutos || 0
    realizadoMinutos = fallback.realizadoTotalMinutos || 0
  }
  const saldoLiquidoMinutos = realizadoMinutos - previstoMinutos
  const creditoMesMinutos = saldoLiquidoMinutos > 0 ? saldoLiquidoMinutos : 0
  return { previstoMinutos, realizadoMinutos, saldoLiquidoMinutos, creditoMesMinutos }
}
