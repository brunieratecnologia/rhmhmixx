import { describe, it, expect } from 'vitest'
import { construirEspelhoMensal } from '@/lib/calculoHoras'
import { detectarInconsistencias, TOLERANCIA_DIVERGENCIA_MIN } from './conferenciaPontoService'
import type { Ausencia, Funcionario, Jornada, RegistroHorario, TratamentoPonto } from '@/types/rh'

/**
 * Testes da detecção de inconsistências da Conferência de Ponto (item 2).
 * Cenários: batida ímpar, dia sem batidas com jornada prevista, divergência de
 * jornada acima da tolerância e idempotência (dia já tratado não reaparece).
 * Valida apenas leitura — nenhuma função grava dados.
 */

const jornadaSegSex: Jornada = {
  id: 'jornada-teste',
  nome: 'Seg a Sex 08:00-18:00',
  dias_trabalho: ['seg', 'ter', 'qua', 'qui', 'sex'],
  dias_folga: ['sab', 'dom'],
  hora_entrada: '08:00',
  hora_inicio_intervalo: '12:00',
  hora_retorno_intervalo: '13:00',
  hora_saida: '18:00',
  duracao_jornada_min: 540,
  atravessa_meia_noite: false,
  created: '',
  updated: '',
}

const funcionario: Funcionario = {
  id: 'f1',
  nome: 'Funcionário Teste',
  cpf: '000.000.000-00',
  email: 'teste@mhmixx.com.br',
  matricula: 'M0001',
  data_admissao: '2025-01-05',
  situacao: 'ativo',
  created: '',
  updated: '',
  expand: { jornada_atual: jornadaSegSex },
}

function reg(id: string, data: string, hora: string): RegistroHorario {
  const [y, m, d] = data.split('-').map(Number)
  const [hh, mm] = hora.split(':').map(Number)
  const ts = new Date(Date.UTC(y, m - 1, d, hh + 3, mm))
  return {
    id,
    funcionario: funcionario.id,
    data_utc: data,
    hora_utc: hora + ':00',
    timestamp_utc: ts.toISOString().replace('T', ' ').replace('Z', ''),
    origem: 'terminal',
    created: '',
    updated: '',
  }
}

function tratamento(tipo: TratamentoPonto['tipo'], data: string): TratamentoPonto {
  return {
    id: `t-${tipo}-${data}`,
    registro: '',
    funcionario: funcionario.id,
    tipo,
    justificativa: 'Conferência de novembro/2026',
    data_tratamento: '2026-12-05',
    data_registro: data,
    created: '',
    updated: '',
  }
}

/** 2026-11-02 é segunda-feira. */
function detectar(dia: string, registros: RegistroHorario[], tratamentos: TratamentoPonto[] = []) {
  const espelho = construirEspelhoMensal({
    ano: 2026,
    mes: 11,
    jornadaAtual: jornadaSegSex,
    historicoJornadas: [],
    registrosMes: registros,
    tratamentosMes: tratamentos,
    ausenciasMes: [],
    feriasMes: [],
  })
  const dias = espelho.dias.filter((d) => d.data === dia)
  return detectarInconsistencias({
    funcionario,
    dias,
    registros,
    tratamentos,
    ausencias: [],
    ferias: [],
    jornadaAtual: jornadaSegSex,
    historicoJornadas: [],
    hojeISO: '2026-12-05',
  })
}

describe('Conferência de Ponto — detecção de inconsistências', () => {
  it('(1) batida ímpar: entrada sem saída gera "registro_incompleto" e sugere incluir a saída faltante', () => {
    const itens = detectar('2026-11-02', [reg('r1', '2026-11-02', '08:00')])
    expect(itens).toHaveLength(1)
    expect(itens[0].tipo).toBe('registro_incompleto')
    expect(itens[0].data).toBe('2026-11-02')
    expect(itens[0].marcacoesOriginais.map((m) => m.hora)).toEqual(['08:00'])
    const incluir = itens[0].operacoesSugeridas.find((o) => o.op === 'incluir')
    expect(incluir).toBeDefined()
    expect(incluir!.hora).toBe('18:00')
    expect(incluir!.tipo_marcacao).toBe('saida')
  })

  it('(2) dia com jornada prevista e NENHUMA batida gera "batidas_faltantes" com horários contratuais sugeridos', () => {
    const itens = detectar('2026-11-03', [])
    expect(itens).toHaveLength(1)
    expect(itens[0].tipo).toBe('batidas_faltantes')
    // Sugestão = horário contratual, mas exige validação humana (texto explícito)
    expect(itens[0].sugestao).toMatch(/REQUER validação humana/)
    const inclusoes = itens[0].operacoesSugeridas.filter((o) => o.op === 'incluir')
    expect(inclusoes.map((o) => o.hora)).toEqual(['08:00', '18:00'])
    expect(inclusoes.map((o) => o.tipo_marcacao)).toEqual(['entrada', 'saida'])
  })

  it('(3) dia de folga (sábado) sem batidas NÃO gera inconsistência', () => {
    // 2026-11-07 é sábado
    const itens = detectar('2026-11-07', [])
    expect(itens).toHaveLength(0)
  })

  it('(4) dia com ausência registrada NÃO gera "batidas_faltantes"', () => {
    const ausencia: Ausencia = {
      id: 'a1',
      funcionario: funcionario.id,
      tipo: 'falta_justificada',
      data_inicio: '2026-11-04',
      data_fim: '2026-11-04',
      status: 'aprovada',
      created: '',
      updated: '',
    }
    const espelho = construirEspelhoMensal({
      ano: 2026,
      mes: 11,
      jornadaAtual: jornadaSegSex,
      historicoJornadas: [],
      registrosMes: [],
      tratamentosMes: [],
      ausenciasMes: [ausencia],
      feriasMes: [],
    })
    const itens = detectarInconsistencias({
      funcionario,
      dias: espelho.dias.filter((d) => d.data === '2026-11-04'),
      registros: [],
      tratamentos: [],
      ausencias: [ausencia],
      ferias: [],
      jornadaAtual: jornadaSegSex,
      historicoJornadas: [],
      hojeISO: '2026-12-05',
    })
    expect(itens).toHaveLength(0)
  })

  it('(5) dia sem batidas no FUTURO da competência não é apontado (data > hoje)', () => {
    // hojeISO simulado = 2026-11-15; dia 20/11 ainda não ocorreu
    const espelho = construirEspelhoMensal({
      ano: 2026,
      mes: 11,
      jornadaAtual: jornadaSegSex,
      historicoJornadas: [],
      registrosMes: [],
      tratamentosMes: [],
      ausenciasMes: [],
      feriasMes: [],
    })
    const itens = detectarInconsistencias({
      funcionario,
      dias: espelho.dias.filter((d) => d.data === '2026-11-20'),
      registros: [],
      tratamentos: [],
      ausencias: [],
      ferias: [],
      jornadaAtual: jornadaSegSex,
      historicoJornadas: [],
      hojeISO: '2026-11-15',
    })
    expect(itens).toHaveLength(0)
  })

  it('(6) jornada completa: previsto 9h, realizado 9h — NÃO gera divergência', () => {
    const itens = detectar('2026-11-02', [
      reg('r1', '2026-11-02', '08:00'),
      reg('r2', '2026-11-02', '12:00'),
      reg('r3', '2026-11-02', '13:00'),
      reg('r4', '2026-11-02', '18:00'),
    ])
    expect(itens).toHaveLength(0)
  })

  it('(7) divergência de jornada: saída 2h antes do previsto gera "divergencia_jornada"', () => {
    const itens = detectar('2026-11-02', [
      reg('r1', '2026-11-02', '08:00'),
      reg('r2', '2026-11-02', '12:00'),
      reg('r3', '2026-11-02', '13:00'),
      reg('r4', '2026-11-02', '16:00'),
    ])
    const div = itens.find((i) => i.tipo === 'divergencia_jornada')
    expect(div).toBeDefined()
    expect(div!.previstoMinutos).toBe(540)
    expect(div!.jornadaPrevistaTexto).toContain('08:00')
  })

  it('(8) dia já tratado (tratamento de correção gravado) NÃO reaparece como pendente (idempotência)', () => {
    const itens = detectar(
      '2026-11-02',
      [reg('r1', '2026-11-02', '08:00')],
      [tratamento('correcao', '2026-11-02')],
    )
    expect(itens).toHaveLength(0)
  })
})
