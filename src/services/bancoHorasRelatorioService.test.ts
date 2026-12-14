import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  construirExtratoFuncionario,
  carregarDadosRelatorioBancoHoras,
  filtrarLancamentosAteDataCorte,
  removerLancamentosAutomaticos,
  gerarCsvBancoHoras,
  FuncionarioBancoHorasResumo,
  RelatorioBancoHorasGeral,
} from './bancoHorasRelatorioService'
import { construirEspelhoMensal } from '@/lib/calculoHoras'
import type { Jornada, BancoHorasLancamento, Funcionario, RegistroHorario } from '@/types/rh'

// Dados de teste dos mocks do PocketBase (fixtures de VITEST — não são dados do app).
// vi.hoisted garante que existam ANTES da içagem automática dos vi.mock abaixo.
const dados = vi.hoisted(() => ({
  funcionarios: [] as unknown[],
  registros_horario: [] as unknown[],
  tratamentos_ponto: [] as unknown[],
  ausencias: [] as unknown[],
  ferias: [] as unknown[],
  historico_jornadas: [] as unknown[],
  banco_horas: [] as unknown[],
}))

vi.mock('@/lib/pocketbase/client', () => ({
  default: {
    collection: (name: string) => ({
      getFullList: async () => (dados as Record<string, unknown[]>)[name] ?? [],
    }),
  },
}))

vi.mock('./rh', () => ({
  feriadosService: { listByAno: async () => [] },
}))

// Jornada padrão MH MIXX (44h semanal): seg-sex, 08h-12h / 13h-18h (9h/dia)
const jornadaSegSex: Jornada = {
  id: 'jornada-mhmixx-1',
  nome: 'Segunda a Sexta (08h às 18h)',
  dias_trabalho: ['seg', 'ter', 'qua', 'qui', 'sex'],
  dias_folga: ['sab', 'dom'],
  hora_entrada: '08:00',
  hora_inicio_intervalo: '12:00',
  hora_retorno_intervalo: '13:00',
  hora_saida: '18:00',
  duracao_jornada_min: 540, // 9h
  atravessa_meia_noite: false,
  created: '',
  updated: '',
}

describe('Relatório e Extrato de Banco de Horas MH MIXX', () => {
  it('1. Deve computar créditos de banco de horas por trabalho após a saída e dia de folga no extrato', () => {
    // 2026-10-01 (Quinta-feira): trabalho de 08:00 até 19:30 (saída prevista 18:00 -> +90 min crédito)
    // 2026-10-04 (Domingo): trabalho em dia de folga das 10:00 às 14:00 (+240 min crédito)
    const espelho = construirEspelhoMensal({
      ano: 2026,
      mes: 10,
      jornadaAtual: jornadaSegSex,
      historicoJornadas: [],
      registrosMes: [
        {
          id: 'r1',
          funcionario: 'f1',
          data_utc: '2026-10-01',
          hora_utc: '08:00:00',
          timestamp_utc: '2026-10-01T11:00:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
        {
          id: 'r2',
          funcionario: 'f1',
          data_utc: '2026-10-01',
          hora_utc: '19:30:00',
          timestamp_utc: '2026-10-01T22:30:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
        {
          id: 'r3',
          funcionario: 'f1',
          data_utc: '2026-10-04',
          hora_utc: '10:00:00',
          timestamp_utc: '2026-10-04T13:00:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
        {
          id: 'r4',
          funcionario: 'f1',
          data_utc: '2026-10-04',
          hora_utc: '14:00:00',
          timestamp_utc: '2026-10-04T17:00:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
      ],
      tratamentosMes: [],
      ausenciasMes: [],
      feriasMes: [],
    })

    const extrato = construirExtratoFuncionario({
      ano: 2026,
      mes: 10,
      diasEspelho: espelho.dias,
      lancamentosManuais: [],
    })

    // Deve ter gerado 2 créditos
    const itemSaida = extrato.find((i) => i.origem === 'trabalho_pos_saida')
    expect(itemSaida).toBeDefined()
    expect(itemSaida?.minutos).toBe(90)
    expect(itemSaida?.horasFormatadas).toBe('+01:30')

    const itemFolga = extrato.find((i) => i.origem === 'dia_folga')
    expect(itemFolga).toBeDefined()
    expect(itemFolga?.minutos).toBe(240)
    expect(itemFolga?.horasFormatadas).toBe('+04:00')
  })

  it('1b. Deve rotular com clareza crédito decorrente de antecipação na entrada >= 30min', () => {
    // 2026-10-05: entrada às 07:15 (45 min antes do previsto de 08:00) e saída às 18:00
    const espelho = construirEspelhoMensal({
      ano: 2026,
      mes: 10,
      jornadaAtual: jornadaSegSex, // 08:00 às 18:00
      historicoJornadas: [],
      registrosMes: [
        {
          id: 'rant1',
          funcionario: 'f1',
          data_utc: '2026-10-05',
          hora_utc: '07:15:00',
          timestamp_utc: '2026-10-05T10:15:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
        {
          id: 'rant2',
          funcionario: 'f1',
          data_utc: '2026-10-05',
          hora_utc: '18:00:00',
          timestamp_utc: '2026-10-05T21:00:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
      ],
      tratamentosMes: [],
      ausenciasMes: [],
      feriasMes: [],
    })

    const extrato = construirExtratoFuncionario({
      ano: 2026,
      mes: 10,
      diasEspelho: espelho.dias,
      lancamentosManuais: [],
    })

    const itemAntecipacao = extrato.find((i) => i.origem === 'antecipacao_entrada')
    expect(itemAntecipacao).toBeDefined()
    expect(itemAntecipacao?.minutos).toBe(45)
    expect(itemAntecipacao?.horasFormatadas).toBe('+00:45')
    expect(itemAntecipacao?.origemLabel).toBe('antecipação ≥30min')
  })

  it('2. Deve registrar ocorrência de atraso quando entrada excede 10 minutos de tolerância', () => {
    // 2026-10-02: entrada às 08:25 (atraso de 25 minutos na jornada de 08:00)
    const espelho = construirEspelhoMensal({
      ano: 2026,
      mes: 10,
      jornadaAtual: jornadaSegSex,
      historicoJornadas: [],
      registrosMes: [
        {
          id: 'r1',
          funcionario: 'f1',
          data_utc: '2026-10-02',
          hora_utc: '08:25:00',
          timestamp_utc: '2026-10-02T11:25:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
        {
          id: 'r2',
          funcionario: 'f1',
          data_utc: '2026-10-02',
          hora_utc: '18:00:00',
          timestamp_utc: '2026-10-02T21:00:00.000Z',
          origem: 'terminal',
          created: '',
          updated: '',
        },
      ],
      tratamentosMes: [],
      ausenciasMes: [],
      feriasMes: [],
    })

    const extrato = construirExtratoFuncionario({
      ano: 2026,
      mes: 10,
      diasEspelho: espelho.dias,
      lancamentosManuais: [],
    })

    const itemAtraso = extrato.find((i) => i.origem === 'atraso_tolerancia')
    expect(itemAtraso).toBeDefined()
    expect(itemAtraso?.minutos).toBe(25)
    expect(itemAtraso?.tipo).toBe('debito')
    expect(itemAtraso?.atrasoOcorrencia).toBeDefined()
    expect(itemAtraso?.atrasoOcorrencia).toContain('25')
  })

  it('3. Deve integrar lançamentos manuais de banco_horas e calcular o saldo corrente acumulado cronológico', () => {
    const lancamentoManual: BancoHorasLancamento = {
      id: 'bh-manual-1',
      funcionario: 'f1',
      data_referencia: '2026-10-15',
      tipo: 'ajuste_manual',
      minutos: 60,
      motivo: 'Ajuste manual concedido pela gerência',
      created: '2026-10-15T10:00:00.000Z',
      updated: '',
      expand: {
        usuario_responsavel: {
          id: 'u1',
          name: 'Gerente Admin',
          nome: 'Gerente Admin',
          email: 'admin@mhmixx.com.br',
          role: 'admin',
          ativo: true,
          created: '',
          updated: '',
        },
      },
    }

    const extrato = construirExtratoFuncionario({
      ano: 2026,
      mes: 10,
      diasEspelho: [],
      lancamentosManuais: [lancamentoManual],
    })

    expect(extrato.length).toBe(1)
    expect(extrato[0].origem).toBe('ajuste_admin')
    expect(extrato[0].minutos).toBe(60)
    expect(extrato[0].saldoAcumuladoFormatado).toBe('+01:00')
    expect(extrato[0].responsavelNome).toBe('Gerente Admin')
  })

  it('4. Deve gerar CSV formatado com BOM UTF-8 e delimitador ponto-e-vírgula para Excel pt-BR', () => {
    const funcionarioMock: FuncionarioBancoHorasResumo = {
      funcionario: {
        id: 'func-1',
        nome: 'Carlos Silva',
        matricula: '001',
        cpf: '12345678901',
        email: 'carlos@mhmixx.com.br',
        data_admissao: '2026-01-15',
        situacao: 'ativo',
        created: '',
        updated: '',
      },
      matricula: '001',
      nome: 'Carlos Silva',
      departamentoNome: 'Produção',
      cargoNome: 'Operador de Máquinas',
      jornadaNome: 'Segunda a Sexta',
      situacao: 'ativo',
      creditosPeriodoMinutos: 120,
      creditosPeriodoFormatado: '+02:00',
      debitosPeriodoMinutos: 30,
      debitosPeriodoFormatado: '-00:30',
      saldoPeriodoMinutos: 90,
      saldoPeriodoFormatado: '+01:30',
      saldoTotalMinutos: 90,
      saldoTotalFormatado: '+01:30',
      totalAtrasosPeriodo: 1,
      extrato: [],
    }

    const relatorioMock: RelatorioBancoHorasGeral = {
      ano: 2026,
      mes: 10,
      funcionarios: [funcionarioMock],
      totalCreditosMinutos: 120,
      totalCreditosFormatado: '+2h',
      totalDebitosMinutos: 30,
      totalDebitosFormatado: '-30m',
      saldoGeralEmpresaMinutos: 90,
      saldoGeralEmpresaFormatado: '+01:30',
      funcionariosSaldoNegativoCount: 0,
      totalFuncionariosAtivos: 1,
    }

    const csv = gerarCsvBancoHoras(relatorioMock, [funcionarioMock])
    expect(csv.startsWith('\uFEFF')).toBe(true) // BOM
    expect(csv).toContain('MH MIXX — AÇAÍ E FRUTAS CONGELADAS')
    expect(csv).toContain('RELATÓRIO DE BANCO DE HORAS - CONSOLIDADO')
    expect(csv).toContain('Outubro/2026')
    expect(csv).toContain('Carlos Silva')
    expect(csv).toContain(';+01:30;')
    expect(csv).toContain('Produção')
  })
})

// ============================================================================
// CORREÇÃO DO SALDO HISTÓRICO (item 5 — "UNIFICAR O BANCO DE HORAS")
// Comportamento-alvo do usuário: Outubro +10h, Novembro +5h, pagamento de −4h
// confirmado em DEZEMBRO ⇒ saldo em NOVEMBRO = +15h (consulta histórica não usa
// pagamento futuro); saldo após o pagamento em DEZEMBRO = +11h.
// ============================================================================
describe('Saldo histórico acumulado — fonte lógica única e data de corte', () => {
  /**
   * Registros de ponto que geram exatamente `minutos` de crédito pós-saída,
   * DISTRIBUÍDOS em dias úteis a partir de `dataUTC` (máx. +2h/dia, para a
   * saída nunca passar da meia-noite). Entrada sempre às 08:00 (sem atraso).
   */
  const registroCreditoPosSaida = (
    id: string,
    funcionario: string,
    dataUTC: string,
    minutos: number,
  ): RegistroHorario[] => {
    const registros: RegistroHorario[] = []
    let restante = minutos
    const cursor = new Date(`${dataUTC}T12:00:00.000Z`)
    let diaIndex = 0
    while (restante > 0 && diaIndex < 40) {
      const dow = cursor.getUTCDay()
      if (dow !== 0 && dow !== 6) {
        const extras = Math.min(120, restante)
        restante -= extras
        const saidaLocalMin = 18 * 60 + extras
        const saidaUTCMín = 21 * 60 + extras
        const fmt = (total: number) =>
          `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}:00`
        const dataISO = cursor.toISOString().slice(0, 10)
        registros.push(
          {
            id: `${id}-${diaIndex}-e`,
            funcionario,
            data_utc: dataISO,
            hora_utc: '08:00:00',
            timestamp_utc: `${dataISO}T11:00:00.000Z`,
            origem: 'terminal',
            created: '',
            updated: '',
          },
          {
            id: `${id}-${diaIndex}-s`,
            funcionario,
            data_utc: dataISO,
            hora_utc: fmt(saidaLocalMin),
            timestamp_utc: `${dataISO}T${fmt(saidaUTCMín)}.000Z`,
            origem: 'terminal',
            created: '',
            updated: '',
          },
        )
        diaIndex++
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    return registros
  }

  const funcionarioF1: Funcionario = {
    id: 'f1',
    nome: 'Colaborador Teste',
    cpf: '12345678901',
    email: 'colaborador@mhmixx.com.br',
    matricula: '001',
    data_admissao: '2026-01-05',
    situacao: 'ativo',
    created: '',
    updated: '',
  }

  const lancamento = (
    id: string,
    dataReferencia: string,
    tipo: BancoHorasLancamento['tipo'],
    minutos: number,
  ): BancoHorasLancamento => ({
    id,
    funcionario: 'f1',
    data_referencia: dataReferencia,
    tipo,
    minutos,
    motivo: 'Pagamento de banco de horas',
    created: `${dataReferencia}T10:00:00.000Z`,
    updated: '',
  })

  beforeEach(() => {
    for (const chave of Object.keys(dados) as (keyof typeof dados)[]) {
      ;(dados[chave] as unknown[]).length = 0
    }
    dados.funcionarios.push(funcionarioF1)
    dados.historico_jornadas.push({
      id: 'hj-1',
      funcionario: 'f1',
      jornada: 'jornada-mhmixx-1',
      data_inicio: '2026-01-05',
      expand: { jornada: jornadaSegSex },
    })
  })

  /**
   * Cenário base: crédito de `minutosOut` em uma data de outubro (dia útil) e
   * `minutosNov` em uma data de novembro (dia útil). Datas escolhidas em dias
   * úteis (terça/quarta) para não dependerem de feriados (mockados como vazio).
   */
  const popularCenarioHistorico = (minutosOut: number, minutosNov: number) => {
    // 2026-10-06 = terça-feira; 2026-11-03 = terça-feira
    dados.registros_horario.push(...registroCreditoPosSaida('out', 'f1', '2026-10-06', minutosOut))
    dados.registros_horario.push(...registroCreditoPosSaida('nov', 'f1', '2026-11-03', minutosNov))
  }

  it('5. Consulta histórica a novembro acumula o crédito de outubro (out +10h, nov +5h ⇒ +15h)', async () => {
    popularCenarioHistorico(600, 300) // +10h em outubro, +5h em novembro

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 11)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')
    expect(resumo).toBeDefined()
    expect(resumo!.saldoTotalMinutos).toBe(900) // +15h
    expect(resumo!.saldoTotalFormatado).toBe('+15:00')
    // O extrato "Histórico Completo" contém lançamentos das duas competências
    const compOutubro = resumo!.extrato.filter((i) => i.data.startsWith('2026-10'))
    const compNovembro = resumo!.extrato.filter((i) => i.data.startsWith('2026-11'))
    expect(compOutubro.length).toBeGreaterThan(0)
    expect(compNovembro.length).toBeGreaterThan(0)
    // O saldo corrente da última linha de novembro reflete a soma acumulada
    expect(compNovembro[0].saldoAcumuladoMinutos).toBe(900)
    // "Saldo Anterior" (antes de novembro) = +10h de outubro
    expect(resumo!.saldoAnteriorAcumuladoMinutos).toBe(600)
  })

  it('6. Consulta histórica a novembro NÃO desconta pagamento confirmado apenas em dezembro', async () => {
    popularCenarioHistorico(600, 300)
    // Pagamento (débito) de 4h confirmado em dezembro/2026
    dados.banco_horas.push(lancamento('bh-pag-dez', '2026-12-10 10:00:00.000Z', 'debito', 240))

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 11)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    expect(resumo.saldoTotalMinutos).toBe(900) // segue +15h
    expect(resumo.saldoTotalFormatado).toBe('+15:00')
    // Nenhum item do extrato pode ser posterior ao fim de novembro
    for (const item of resumo.extrato) {
      expect(item.data <= '2026-11-30').toBe(true)
    }
  })

  it('7. Consulta a dezembro aplica o pagamento e o saldo acumulado passa a +11h', async () => {
    popularCenarioHistorico(600, 300)
    dados.banco_horas.push(lancamento('bh-pag-dez', '2026-12-10 10:00:00.000Z', 'debito', 240))

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 12)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    expect(resumo.saldoTotalMinutos).toBe(660) // +11h
    expect(resumo.saldoTotalFormatado).toBe('+11:00')
    // O pagamento aparece como débito de 4h na competência de dezembro
    const pagamentos = resumo.extrato.filter(
      (i) => i.origem === 'ajuste_admin' && i.tipo === 'debito',
    )
    expect(pagamentos.length).toBe(1)
    expect(pagamentos[0].minutos).toBe(240)
    expect(pagamentos[0].horasFormatadas).toBe('-04:00')
  })

  it('8. Crédito apurado pelo espelho não é duplicado por lançamento automático persistido em banco_horas', async () => {
    popularCenarioHistorico(600, 300)
    // O hook de apuração persiste o MESMO crédito de outubro com motivo "Apuração automática…"
    dados.banco_horas.push(lancamento('bh-auto-out', '2026-10-06 00:00:00.000Z', 'credito', 600))
    // E o motivo precisa iniciar com o prefixo reconhecido pela fonte lógica única
    dados.banco_horas[0] = {
      ...(dados.banco_horas[0] as BancoHorasLancamento),
      motivo: 'Apuração automática de ponto (2026-10-06): crédito por horas trabalhadas.',
    }

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 10)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    // Sem o descarte dos automáticos, o crédito apareceria em dobro (+20h)
    expect(resumo.saldoTotalMinutos).toBe(600)
    // O lançamento automático persistido não entra no extrato
    expect(resumo.extrato.some((i) => i.id === 'bh-auto-out')).toBe(false)
  })

  it('9. Pagamento parcial (10h de 25h30) reduz o saldo para 15h30 imediatamente no extrato', async () => {
    popularCenarioHistorico(600, 930) // out +10h; nov +15h30 ⇒ acumulado 25h30
    // Pagamento parcial de 10h na própria competência de novembro
    dados.banco_horas.push(lancamento('bh-parcial', '2026-11-20 10:00:00.000Z', 'debito', 600))

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 11)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    expect(resumo.saldoTotalMinutos).toBe(930) // 25h30 − 10h = 15h30
    expect(resumo.saldoTotalFormatado).toBe('+15:30')
    const pagamento = resumo.extrato.find((i) => i.id === 'bh-parcial')
    expect(pagamento).toBeDefined()
    expect(pagamento!.tipo).toBe('debito')
    expect(pagamento!.saldoAcumuladoMinutos).toBe(930)
  })

  it('10. filtrarLancamentosAteDataCorte descarta pagamentos futuros e ajuste_manual com sinal negativo baixa o saldo', async () => {
    const filtrados = filtrarLancamentosAteDataCorte(
      [
        lancamento('a', '2026-11-05 10:00:00.000Z', 'debito', 60),
        lancamento('b', '2026-12-20 10:00:00.000Z', 'debito', 120),
      ],
      '2026-11-30',
    )
    expect(filtrados.map((l) => l.id)).toEqual(['a'])

    const automaticos = removerLancamentosAutomaticos([
      lancamento('c', '2026-11-05 10:00:00.000Z', 'credito', 60),
      {
        ...lancamento('d', '2026-11-06 10:00:00.000Z', 'credito', 60),
        motivo: 'Apuração automática de ponto (2026-11-06).',
      },
    ])
    expect(automaticos.map((l) => l.id)).toEqual(['c'])
  })

  it('11. Tratamento explícito por tipo: credito soma, debito subtrai e ajuste_manual assume o sinal do valor', async () => {
    popularCenarioHistorico(600, 300)
    dados.banco_horas.push(lancamento('bh-cred-manual', '2026-11-12 10:00:00.000Z', 'credito', 120))
    dados.banco_horas.push(
      lancamento('bh-ajuste-neg', '2026-11-13 10:00:00.000Z', 'ajuste_manual', -90),
    )

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 11)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    // 600 + 300 + 120 − 90 = 930 (+15h30)
    expect(resumo.saldoTotalMinutos).toBe(930)
    expect(resumo.saldoTotalFormatado).toBe('+15:30')
  })
})

// ============================================================================
// HOTFIX 07C.1 — DATA OFICIAL DE INÍCIO DO BANCO DE HORAS (v0.0.72)
// Caso real do Ailton (matrícula 002): ponto implantado em setembro/2026, mas o
// controle oficial do banco só começou em 01/10/2026. Setembro inteiro e os
// dias de outubro anteriores à data oficial são "sem controle" (sem débito
// fictício de ausência, sem crédito), independentemente dos registros ali.
// ============================================================================
describe('Data oficial de início do Banco de Horas — corte da apuração', () => {
  /** Ausência integral em um dia útil (geraria débito fictício se apurado). */
  const ausenciaDiaUtil = (data: string) => ({
    id: `aus-${data}`,
    funcionario: 'f1',
    categoria: 'falta',
    situacao: 'nao_justificada',
    data_inicio: `${data} 00:00:00.000Z`,
    data_fim: `${data} 23:59:59.000Z`,
    created: '',
    updated: '',
  })

  const lancamento = (
    id: string,
    dataReferencia: string,
    tipo: BancoHorasLancamento['tipo'],
    minutos: number,
  ): BancoHorasLancamento => ({
    id,
    funcionario: 'f1',
    data_referencia: dataReferencia,
    tipo,
    minutos,
    motivo: 'Apuração automática de ponto',
    created: dataReferencia,
    updated: '',
  })

  it('12. Dias de setembro/2026 (antes da data oficial 01/10/2026) não geram débito de ausência', async () => {
    // Falta integral em 2026-09-14 (segunda-feira) — seria −9h se apurada
    dados.ausencias.push(ausenciaDiaUtil('2026-09-14'))
    // E também um débito de ausência em 2026-10-01 (dia APÓS a data oficial: conta)

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 9)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    // Setembro inteiro é anterior à data oficial: nada é apurado
    expect(resumo.saldoTotalMinutos).toBe(0)
    expect(resumo.extrato.filter((i) => i.data.startsWith('2026-09'))).toHaveLength(0)
  })

  it('13. No mês de início, dias anteriores à data oficial são "sem controle" e dias a partir dela são apurados', async () => {
    // 2026-10-05 (segunda): falta integral → −9h (dia APÓS 01/10: apurado)
    dados.ausencias.push(ausenciaDiaUtil('2026-10-05'))

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 10)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    // Só o dia 05 é apurado: −9h. Os dias 01–30... nada além dele.
    expect(resumo.saldoTotalMinutos).toBe(-540)
    const debitos = resumo.extrato.filter((i) => i.tipo === 'debito')
    expect(debitos).toHaveLength(1)
    expect(debitos[0].data).toBe('2026-10-05')
    expect(debitos[0].minutos).toBe(540)
  })

  it('14. Débito fictício de ausência de setembro NÃO entra no extrato de novembro (caso Ailton)', async () => {
    // Cenário do dono: ausências em setembro/2026 geravam −184h53 de saldo fictício
    dados.ausencias.push(ausenciaDiaUtil('2026-09-14'))
    dados.ausencias.push(ausenciaDiaUtil('2026-09-15'))
    dados.ausencias.push(ausenciaDiaUtil('2026-09-16'))

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 11)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    // Setembro é anterior ao corte: nenhum débito fictício no extrato
    expect(resumo.extrato.filter((i) => i.data.startsWith('2026-09'))).toHaveLength(0)
    expect(resumo.saldoAnteriorAcumuladoMinutos ?? 0).toBe(0)
  })

  it('15. Reapuração idempotente: a fonte lógica única descarta o lançamento automático persistido ANTES do corte', async () => {
    // Lançamento automático persistido pelo hook em setembro (competência anterior
    // ao corte) — a fonte lógica única descarta automáticos E o corte descarta a
    // competência inteira, então o reaproveitamento não duplica nem revive o débito
    dados.banco_horas.push({
      ...lancamento('bh-auto-set', '2026-09-14 00:00:00.000Z', 'credito', 540),
      motivo: 'Apuração automática de ponto (2026-09-14): débito por ausência.',
    })

    const relatorio = await carregarDadosRelatorioBancoHoras(2026, 10)

    const resumo = relatorio.funcionarios.find((f) => f.funcionario.id === 'f1')!
    expect(resumo.extrato.some((i) => i.id === 'bh-auto-set')).toBe(false)
    expect(resumo.saldoTotalMinutos).toBe(0)
  })
})
