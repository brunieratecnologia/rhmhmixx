import { describe, it, expect } from 'vitest'
import { converterHoraUtcParaSP } from './fusoHorario'

describe('conversão de fuso UTC → São Paulo (leitura do espelho de ponto)', () => {
  it('converte timestamp_utc com sufixo Z: 19:07 UTC → 16:07 SP (caso real 25/11, funcionário 007)', () => {
    expect(converterHoraUtcParaSP('2026-11-25T19:07:05.105Z')).toBe('16:07')
  })

  it('converte timestamp_utc sem sufixo Z: 19:07 UTC → 16:07 SP', () => {
    expect(converterHoraUtcParaSP('2026-11-25T19:07:05')).toBe('16:07')
  })

  it('converte hora_utc como UTC: 19:07:05 → 16:07 SP', () => {
    expect(converterHoraUtcParaSP('19:07:05')).toBe('16:07')
  })

  it('converte hora_utc HH:MM como UTC: 19:07 → 16:07 SP', () => {
    expect(converterHoraUtcParaSP('19:07')).toBe('16:07')
  })

  it('converte 00:30 UTC → 21:30 SP do dia anterior (não erro de parsing)', () => {
    expect(converterHoraUtcParaSP('00:30:00')).toBe('21:30')
  })

  it('quando a conversão não é possível, mantém o comportamento atual (fallback slice(0,5))', () => {
    expect(converterHoraUtcParaSP('')).toBe('')
    expect(converterHoraUtcParaSP('horario-invalido')).toBe('horai')
  })

  it('null/undefined → valor vazio (comportamento atual mantido)', () => {
    expect(converterHoraUtcParaSP(null as unknown as string)).toBe('')
    expect(converterHoraUtcParaSP(undefined as unknown as string)).toBe('')
  })
})
