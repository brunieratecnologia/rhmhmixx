/**
 * Conversão de fuso para leitura/exibição de horários armazenados em UTC.
 * São Paulo é UTC-3 fixo desde 2019 (sem horário de verão).
 */

/**
 * Converte um horário armazenado em UTC para HH:MM no fuso America/Sao_Paulo.
 * - Somente hora ("19:07" ou "19:07:05"): deslocamento fixo UTC-3 com virada de dia
 *   (22:30 → 19:30; 01:30 → 22:30).
 * - ISO completo com data ("2026-11-25 19:07:05Z"): formatado em America/Sao_Paulo.
 * - Fallback: devolve o valor bruto (HH:MM) quando não é possível converter.
 */
export function converterHoraUtcParaSP(horaUtc: string): string {
  const texto = (horaUtc || '').toString()
  const bruto = texto.slice(0, 5)
  const mHora = texto.match(/(\d{1,2}):(\d{2})/)
  if (!mHora) return bruto
  try {
    if (texto.length > 8) {
      // ISO completo (com data): garante timezone UTC e converte via Intl
      const temFuso = /[Zz]$/.test(texto) || /[+-]\d{2}:?\d{2}$/.test(texto)
      const iso = texto.split(' ').join('T') + (temFuso ? '' : 'Z')
      const d = new Date(iso)
      if (isNaN(d.getTime())) return bruto
      return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d)
    }
    // Somente hora armazenada em UTC: deslocamento fixo UTC-3
    const total = (parseInt(mHora[1], 10) * 60 + parseInt(mHora[2], 10) - 180 + 1440) % 1440
    return (
      String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0')
    )
  } catch {
    return bruto
  }
}
