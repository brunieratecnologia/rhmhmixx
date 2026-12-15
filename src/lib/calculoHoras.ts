import type {
  Jornada,
  RegistroHorario,
  TratamentoPonto,
  Ausencia,
  Ferias,
  DiaSemanaSigla,
  HorarioDiaSemana,
  Feriado,
} from '@/types/rh'

export interface MarcacaoInterpreta {
  id?: string
  horario: string // HH:MM
  tipo: 'entrada' | 'inicio_intervalo' | 'retorno_intervalo' | 'saida' | 'avulsa'
  origem: 'terminal' | 'tratamento_fechamento' | 'admin' | 'intervalo_automatico'
  registroOriginal?: RegistroHorario
  tratamento?: TratamentoPonto
  automatico?: boolean
  anulado?: boolean
  motivoAnulacao?: string
  offline_sync?: boolean
  corrigida?: boolean
  horarioOriginal?: string
  motivoCorrecao?: string
}

export interface DiaEspelhoCalculado {
  data: string // YYYY-MM-DD
  diaSemana: string // seg, ter, etc.
  diaSemanaLabel: string // Seg, Ter, etc.
  diaNumero: number // 1 a 31
  jornadaPrevista: Jornada | null
  previstoMinutos: number
  previstoFormatado: string // Ex: "08:00 - 18:00" ou "Folga"
  horarioPrevistoFormatado?: string // Ex: "08:00 - 18:00" ou "Folga"
  cargaPrevistaFormatada?: string // Ex: "carga 9h" ou "carga 8h 48m"
  ehDiaFolga: boolean
  ehFeriado: boolean
  feriadoDescricao?: string
  marcacoesOriginais: RegistroHorario[]
  tratamentosDoDia: TratamentoPonto[]
  todasMarcacoes: MarcacaoInterpreta[]
  intervaloAutomaticoAplicado: boolean
  intervaloInfo?: {
    inicio: string
    retorno: string
    duracaoMinutos: number
  }
  realizadoMinutos: number
  realizadoFormatado: string // Ex: "08:12"
  diferencaMinutos: number // realizado - previsto
  diferencaFormatada: string // Ex: "+00:12" ou "-00:45" ou "00:00"
  horasBancoCreditoMinutos: number // Minutos totais de crédito no banco de horas (após saída prevista + antecedência >= 30min + folga/feriado)
  horasBancoCreditoFormatado: string
  horasBancoCreditoPosSaidaMinutos?: number // Minutos trabalhados após a saída prevista
  horasBancoCreditoAntecipacaoMinutos?: number // Minutos trabalhados com antecedência >= 30min da entrada prevista
  horasBancoDebitoMinutos: number // Minutos de débito / atraso que excederam a tolerância de 10 min
  horasBancoDebitoFormatado: string
  atrasoMinutos: number // Minutos de atraso além da tolerância de 10 min
  entradaTolerada: boolean // Se chegou atrasado mas dentro da tolerância de 10 min (não gera ocorrência)
  variacoesToleradasMinutos?: number // Cláusula 5 (art. 58 §1º): variações de almoço/saída dentro de 5min/marcação e teto de 10min/dia — abonadas
  variacoesDebitoMinutos?: number // Cláusula 5: tempo apurado INTEGRALMENTE quando a variação excede 5min/marcação ou o teto de 10min/dia
  ocorrencias: {
    tipo:
      | 'marcacao_incompleta'
      | 'ausencia'
      | 'atestado'
      | 'ferias'
      | 'feriado'
      | 'atraso'
      | 'extra'
      | 'folga_trabalhada'
      | 'variacao_marcacao'
      | 'info'
    descricao: string
    severidade: 'baixo' | 'atencao' | 'alerta'
    justificado?: boolean
    atestadoId?: string
    atestadoNome?: string
    atestadoArquivo?: string
    minutos?: number
  }[]
  temAtestado: boolean
  temFerias: boolean
  temAusencia: boolean
  minutosExtraAntesJornadaMinutos?: number
}

export interface ResumoEspelhoMensal {
  totalDiasNoMes: number
  totalDiasTrabalhados: number
  totalDiasFolga: number
  totalDiasFeriado?: number
  previstoTotalMinutos: number
  realizadoTotalMinutos: number
  saldoTotalMinutos: number // realizado - previsto
  horasExtrasMinutos: number // soma das diferenças positivas dos dias de trabalho
  horasFaltasMinutos: number // soma das diferenças negativas dos dias de trabalho
  totalBancoCreditoMinutos: number // Total de crédito para Banco de Horas (após saída prevista + folgas/feriados trabalhados)
  totalBancoDebitoMinutos: number // Total de débito para Banco de Horas (atrasos > 10m + faltas)
  totalVariacoesDebitoMinutos?: number // Cláusula 5: débitos por variações de marcação apuradas integralmente
  totalExtraAntesJornadaMinutos?: number // Trabalho extraordinário real antes da entrada prevista
  totalOcorrencias: number
  totalMarcacoesIncompletas: number
  totalAtestados: number
  totalAtrasos: number
}

/**
 * Converte string de horário "HH:MM" ou "HH:MM:SS" em minutos a partir de 00:00
 */
export function timeStringToMinutes(timeStr?: string | null): number {
  if (!timeStr) return 0
  const clean = timeStr.trim().slice(0, 5)
  const [h, m] = clean.split(':').map((v) => parseInt(v, 10))
  if (isNaN(h) || isNaN(m)) return 0
  return h * 60 + m
}

/**
 * Converte minutos para string formatada "HH:MM"
 */
export function minutesToTimeString(minutes: number): string {
  const abs = Math.abs(minutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  const padH = String(h).padStart(2, '0')
  const padM = String(m).padStart(2, '0')
  return `${padH}:${padM}`
}

/**
 * Converte minutos com sinal para exibição (+HH:MM, -HH:MM, 00:00)
 */
export function minutesToSignedString(minutes: number): string {
  if (minutes === 0) return '00:00'
  const sign = minutes > 0 ? '+' : '-'
  return `${sign}${minutesToTimeString(minutes)}`
}

/**
 * Converte minutos em formato decimal ("8,5h" ou "8h 30m")
 */
export function minutesToHoursText(minutes: number): string {
  const sign = minutes < 0 ? '-' : ''
  const abs = Math.abs(minutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  if (m === 0) return `${sign}${h}h`
  return `${sign}${h}h ${m}m`
}

/**
 * Retorna o dia da semana no formato de 3 letras utilizado pelo sistema ('seg', 'ter', etc.)
 */
export function getDiaSemanaSigla(dateStr: string): DiaSemanaSigla {
  // Use noon to avoid timezone border shifts
  const d = new Date(dateStr + 'T12:00:00Z')
  const day = d.getUTCDay()
  const map: DiaSemanaSigla[] = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab']
  return map[day]
}

export function getDiaSemanaLabel(sigla: string): string {
  const map: Record<string, string> = {
    seg: 'Segunda',
    ter: 'Terça',
    qua: 'Quarta',
    qui: 'Quinta',
    sex: 'Sexta',
    sab: 'Sábado',
    dom: 'Domingo',
  }
  return map[sigla] || sigla
}

/**
 * Retorna a configuração de horário específica para um dia da semana na jornada.
 * Retrocompatibilidade total: se grade_semanal não existir ou o dia não constar nela,
 * cai para a configuração global existente (hora_entrada, hora_saida, dias_trabalho, dias_folga).
 */
export function getHorarioDiaJornada(
  jornada: Jornada | null,
  diaSigla: DiaSemanaSigla,
): HorarioDiaSemana | null {
  if (!jornada) return null

  // 1. Prioriza grade_semanal se presente
  if (jornada.grade_semanal && jornada.grade_semanal[diaSigla]) {
    const diaConfig = jornada.grade_semanal[diaSigla]
    if (!diaConfig.ativo) {
      return {
        ativo: false,
        hora_entrada: '',
        hora_saida: '',
        duracao_min: 0,
        atravessa_meia_noite: false,
      }
    }

    let duracao = diaConfig.duracao_min
    if (!duracao || duracao <= 0) {
      const ent = timeStringToMinutes(diaConfig.hora_entrada)
      let sai = timeStringToMinutes(diaConfig.hora_saida)
      const atravessa = Boolean(
        diaConfig.atravessa_meia_noite ||
        (diaConfig.hora_entrada && diaConfig.hora_saida && sai < ent),
      )
      if (sai < ent || atravessa) {
        sai += 24 * 60
      }
      let tot = sai - ent
      if (diaConfig.hora_inicio_intervalo && diaConfig.hora_retorno_intervalo) {
        const intIni = timeStringToMinutes(diaConfig.hora_inicio_intervalo)
        let intFim = timeStringToMinutes(diaConfig.hora_retorno_intervalo)
        if (intFim < intIni || (atravessa && intFim < intIni)) {
          intFim += 24 * 60
        }
        const diffInt = intFim - intIni
        if (diffInt > 0) tot -= diffInt
      }
      duracao = Math.max(0, tot)
    }

    return {
      ativo: true,
      hora_entrada: diaConfig.hora_entrada || '',
      hora_inicio_intervalo: diaConfig.hora_inicio_intervalo || '',
      hora_retorno_intervalo: diaConfig.hora_retorno_intervalo || '',
      hora_saida: diaConfig.hora_saida || '',
      duracao_min: duracao,
      atravessa_meia_noite: Boolean(
        diaConfig.atravessa_meia_noite ||
        (diaConfig.hora_entrada &&
          diaConfig.hora_saida &&
          timeStringToMinutes(diaConfig.hora_saida) < timeStringToMinutes(diaConfig.hora_entrada)),
      ),
    }
  }

  // 2. Fallback retrocompatível: configuração global
  const ehFolga = jornada.dias_folga?.includes(diaSigla)
  const ehTrabalho = jornada.dias_trabalho?.includes(diaSigla)
  if (ehFolga || !ehTrabalho) {
    return {
      ativo: false,
      hora_entrada: '',
      hora_saida: '',
      duracao_min: 0,
      atravessa_meia_noite: false,
    }
  }

  let duracao = jornada.duracao_jornada_min
  if (!duracao || duracao <= 0) {
    const ent = timeStringToMinutes(jornada.hora_entrada)
    let sai = timeStringToMinutes(jornada.hora_saida)
    const atravessa = Boolean(
      jornada.atravessa_meia_noite || (jornada.hora_entrada && jornada.hora_saida && sai < ent),
    )
    if (sai < ent || atravessa) {
      sai += 24 * 60
    }
    let tot = sai - ent
    if (jornada.hora_inicio_intervalo && jornada.hora_retorno_intervalo) {
      const intIni = timeStringToMinutes(jornada.hora_inicio_intervalo)
      let intFim = timeStringToMinutes(jornada.hora_retorno_intervalo)
      if (intFim < intIni || (atravessa && intFim < intIni)) {
        intFim += 24 * 60
      }
      const diffInt = intFim - intIni
      if (diffInt > 0) tot -= diffInt
    }
    duracao = Math.max(0, tot)
  }

  return {
    ativo: true,
    hora_entrada: jornada.hora_entrada || '',
    hora_inicio_intervalo: jornada.hora_inicio_intervalo || '',
    hora_retorno_intervalo: jornada.hora_retorno_intervalo || '',
    hora_saida: jornada.hora_saida || '',
    duracao_min: Math.max(0, duracao || 0),
    atravessa_meia_noite: Boolean(
      jornada.atravessa_meia_noite ||
      (jornada.hora_entrada &&
        jornada.hora_saida &&
        timeStringToMinutes(jornada.hora_saida) < timeStringToMinutes(jornada.hora_entrada)),
    ),
  }
}

/**
 * Calcula a duração prevista da jornada diária em minutos.
 * Suporta grade semanal por dia e jornadas que ultrapassam a meia-noite.
 */
export function calcularPrevistoJornada(jornada: Jornada | null, diaSigla: string): number {
  if (!jornada) return 0
  const horarioDia = getHorarioDiaJornada(jornada, diaSigla as DiaSemanaSigla)
  if (!horarioDia || !horarioDia.ativo) return 0
  return horarioDia.duracao_min
}

/**
 * Extrai o horário no fuso America/Sao_Paulo (HH:MM) a partir de um ISO timestamp UTC
 */
export function getSPTimeFromUtc(utcIso: string): string {
  try {
    const d = new Date(utcIso)
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return utcIso.slice(11, 16)
  }
}

/**
 * Extrai a data no fuso America/Sao_Paulo (YYYY-MM-DD) a partir de um ISO timestamp UTC
 */
export function getSPDateFromUtc(utcIso: string): string {
  try {
    const d = new Date(utcIso)
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d)
  } catch {
    return utcIso.slice(0, 10)
  }
}

/**
 * Combina marcações originais do terminal com os tratamentos complementares do fechamento
 * na ordem cronológica e interpreta a sequência:
 * [Entrada 1, Saída Intervalo, Retorno Intervalo, Saída Final, ...]
 *
 * Suporta marcações que passam da meia-noite quando a jornada for noturna.
 */
export function calcularHorasRealizadas(
  marcacoesOriginais: RegistroHorario[],
  tratamentosDoDia: TratamentoPonto[],
  jornada: Jornada | null,
  opcoes?: {
    ehDiaFolga?: boolean
    diaSigla?: DiaSemanaSigla
  },
): {
  minutosTrabalhados: number
  todasMarcacoes: MarcacaoInterpreta[]
  isIncompleto: boolean
  intervaloAutomaticoAplicado: boolean
  intervaloInfo?: {
    inicio: string
    retorno: string
    duracaoMinutos: number
  }
  minutosTrabalhadosAntesDaEntrada?: number
} {
  const listaFisica: MarcacaoInterpreta[] = []

  // Mapeia registros que foram anulados por tratamentos complementares
  const registrosAnuladosMap = new Map<string, TratamentoPonto>()
  for (const trat of tratamentosDoDia) {
    if (trat.tipo === 'anulacao' && trat.registro) {
      registrosAnuladosMap.set(trat.registro, trat)
    }
  }

  // Lista de marcações anuladas que ainda assim serão mostradas visualmente como anuladas
  const marcacoesAnuladasAuditaveis: MarcacaoInterpreta[] = []

  // 1. Marcações originais batidas no terminal
  // Regra de deduplicação retroativa de segurança: registros consecutivos com horário idêntico ou <90s
  // Caso não tenham sido anulados no banco, anula os excedentes
  const DEDUP_WINDOW_MS = 90 * 1000 // 90 segundos

  // Ordenar registros originais por timestamp_utc / created
  const regsOriginaisOrdenados = [...marcacoesOriginais].sort((a, b) => {
    const tA = new Date(a.timestamp_utc || a.created).getTime()
    const tB = new Date(b.timestamp_utc || b.created).getTime()
    return tA - tB
  })

  let lastKeptTs: number | null = null

  for (const reg of regsOriginaisOrdenados) {
    const horario = reg.timestamp_utc
      ? getSPTimeFromUtc(reg.timestamp_utc)
      : reg.hora_utc.slice(0, 5)

    const ts = new Date(reg.timestamp_utc || reg.created).getTime()

    // Checa se está explicitamente anulado no banco
    const tratAnulacao = registrosAnuladosMap.get(reg.id)

    // Checa também deduplicação retroativa dinâmica (<90s do anterior válido mantido)
    let ehDuplicataJanela = false
    if (!tratAnulacao && lastKeptTs !== null) {
      const diff = ts - lastKeptTs
      if (diff >= 0 && diff < DEDUP_WINDOW_MS) {
        ehDuplicataJanela = true
      }
    }

    if (tratAnulacao || ehDuplicataJanela) {
      // Marcação anulada! Desconsiderada em todos os totais, mas visível com marcação auditável de anulação
      marcacoesAnuladasAuditaveis.push({
        id: reg.id,
        horario,
        tipo: 'avulsa',
        origem: 'terminal',
        registroOriginal: reg,
        offline_sync: Boolean(reg.offline_sync),
        anulado: true,
        motivoAnulacao:
          tratAnulacao?.justificativa ||
          'Batida duplicada consecutiva dentro de 90s desconsiderada pelo sistema',
        tratamento: tratAnulacao,
      })
    } else {
      listaFisica.push({
        id: reg.id,
        horario,
        tipo: 'avulsa',
        origem: 'terminal',
        registroOriginal: reg,
        offline_sync: Boolean(reg.offline_sync),
      })
      lastKeptTs = ts
    }
  }

  // 2. Marcações adicionadas em tratamentos de fechamento (que não sejam anulações)
  for (const trat of tratamentosDoDia) {
    if (trat.tipo !== 'anulacao' && trat.hora_registro) {
      // Se tiver registro original vinculado ou origem_ajuste = correcao_horario_batida,
      // busca o horário original no registro ou na informação corrigida
      let ehCorrecao = trat.origem_ajuste === 'correcao_horario_batida'
      let horaOriginal: string | undefined = undefined

      if (trat.registro) {
        const regVinculado = marcacoesOriginais.find((r) => r.id === trat.registro)
        if (regVinculado) {
          ehCorrecao = true
          horaOriginal = regVinculado.timestamp_utc
            ? getSPTimeFromUtc(regVinculado.timestamp_utc)
            : regVinculado.hora_utc.slice(0, 5)
        }
      }

      // Se ainda não encontrou horaOriginal mas informacao_corrigida menciona "Horário corrigido de HH:MM para HH:MM"
      if (!horaOriginal && trat.informacao_corrigida) {
        const match = trat.informacao_corrigida.match(/de\s+(\d{2}:\d{2})\s+para/i)
        if (match && match[1]) {
          horaOriginal = match[1]
          ehCorrecao = true
        }
      }

      listaFisica.push({
        id: trat.id,
        horario: trat.hora_registro.slice(0, 5),
        tipo: (trat.tipo_marcacao as any) || 'avulsa',
        origem: 'tratamento_fechamento',
        tratamento: trat,
        corrigida: ehCorrecao,
        horarioOriginal: horaOriginal,
        motivoCorrecao: trat.justificativa,
      })
    }
  }

  // Ordena cronologicamente por horário
  listaFisica.sort((a, b) => {
    return timeStringToMinutes(a.horario) - timeStringToMinutes(b.horario)
  })

  const totalBatidasReais = listaFisica.length

  // Casos sem batidas válidas:
  if (totalBatidasReais === 0) {
    return {
      minutosTrabalhados: 0,
      todasMarcacoes: marcacoesAnuladasAuditaveis,
      isIncompleto: false,
      intervaloAutomaticoAplicado: false,
    }
  }

  // Resolve horários do dia específico da semana (suporta grade_semanal por dia)
  const diaConfig = opcoes?.diaSigla ? getHorarioDiaJornada(jornada, opcoes.diaSigla) : null
  const horaEntradaRef = diaConfig ? diaConfig.hora_entrada : jornada?.hora_entrada || ''
  const horaIniIntRef = diaConfig
    ? diaConfig.hora_inicio_intervalo || ''
    : jornada?.hora_inicio_intervalo || ''
  const horaRetIntRef = diaConfig
    ? diaConfig.hora_retorno_intervalo || ''
    : jornada?.hora_retorno_intervalo || ''
  const ehNoturno = diaConfig
    ? Boolean(diaConfig.atravessa_meia_noite)
    : Boolean(jornada?.atravessa_meia_noite)
  const ehDiaFolga =
    opcoes?.ehDiaFolga !== undefined ? opcoes.ehDiaFolga : diaConfig ? !diaConfig.ativo : false

  // Verifica se o dia possui intervalo previsto configurado
  const temIntervaloConfigurado = Boolean(
    horaIniIntRef && horaRetIntRef && horaIniIntRef.trim() !== '' && horaRetIntRef.trim() !== '',
  )

  let intIniMin = 0
  let intFimMin = 0
  let duracaoIntervaloMin = 0

  if (temIntervaloConfigurado) {
    intIniMin = timeStringToMinutes(horaIniIntRef)
    intFimMin = timeStringToMinutes(horaRetIntRef)
    if (intFimMin < intIniMin || (ehNoturno && intFimMin < intIniMin)) {
      intFimMin += 24 * 60
    }
    duracaoIntervaloMin = Math.max(0, intFimMin - intIniMin)
  }

  // REGRA DE INTERVALO AUTOMÁTICO vs BATIDAS REAIS:
  // Se o funcionário tiver 4 ou mais marcações (ou se tiver registrado saídas/retornos de intervalo):
  // Usamos as batidas reais sem adicionar intervalo automático, evitando duplo desconto.
  //
  // Se o funcionário tiver exatamente 2 marcações (ex: 08:00 Entrada e 17:00 Saída sem batida de almoço)
  // e for um dia com jornada de trabalho e intervalo configurado:
  // Aplicamos o intervalo automático previsto da jornada vigente do funcionário.
  //
  // Casos de borda:
  // - O intervalo automático só se aplica se o período trabalhado (entrada -> saída) englobar
  //   ou sobrepor o período do intervalo previsto. Se o funcionário saiu antes do almoço
  //   (ex: 08:00 às 11:30 e o almoço é 12:00-13:00), não se desconta intervalo automático!
  // - Em dia de folga/DSR, não se aplica intervalo automático a menos que explicitamente solicitado.
  // - Se houver marcação incompleta (1 batida ou 3 batidas), o dia fica com pendência de marcação incompleta.

  let aplicarIntervaloAutomatico = false
  let intervaloInfo:
    | {
        inicio: string
        retorno: string
        duracaoMinutos: number
      }
    | undefined = undefined

  const listaFinal: MarcacaoInterpreta[] = []

  if (
    totalBatidasReais === 2 &&
    temIntervaloConfigurado &&
    duracaoIntervaloMin > 0 &&
    !ehDiaFolga
  ) {
    const entMin = timeStringToMinutes(listaFisica[0].horario)
    let saiMin = timeStringToMinutes(listaFisica[1].horario)

    if (saiMin < entMin || (ehNoturno && saiMin < entMin)) {
      saiMin += 24 * 60
    }

    // Normaliza horários de intervalo para a linha temporal da jornada
    let intIniAjustado = intIniMin
    let intFimAjustado = intFimMin

    if (ehNoturno) {
      // Se jornada noturna (ex: 22:00 às 06:00, almoço 02:00 às 03:00)
      const horaEntradaJornada = timeStringToMinutes(horaEntradaRef)
      if (intIniAjustado < horaEntradaJornada) {
        intIniAjustado += 24 * 60
        intFimAjustado += 24 * 60
      }
    }

    // Verifica se o intervalo cai dentro do período em que o funcionário esteve presente
    const periodoPresencaMin = saiMin - entMin
    const intervaloCaiDentroDaPresenca = entMin <= intIniAjustado && saiMin >= intFimAjustado

    // Se o colaborador trabalhou tempo suficiente e o intervalo cai dentro da sua permanência:
    if (intervaloCaiDentroDaPresenca && periodoPresencaMin > duracaoIntervaloMin) {
      aplicarIntervaloAutomatico = true
      intervaloInfo = {
        inicio: horaIniIntRef.slice(0, 5),
        retorno: horaRetIntRef.slice(0, 5),
        duracaoMinutos: duracaoIntervaloMin,
      }

      // Constrói a lista com as 4 marcações: Entrada, Início Int (Auto), Retorno Int (Auto), Saída
      listaFinal.push({
        ...listaFisica[0],
        tipo: 'entrada',
      })

      listaFinal.push({
        id: `auto-int-ini-${listaFisica[0].id || 'dia'}`,
        horario: horaIniIntRef.slice(0, 5),
        tipo: 'inicio_intervalo',
        origem: 'intervalo_automatico',
        automatico: true,
      })

      listaFinal.push({
        id: `auto-int-fim-${listaFisica[1].id || 'dia'}`,
        horario: horaRetIntRef.slice(0, 5),
        tipo: 'retorno_intervalo',
        origem: 'intervalo_automatico',
        automatico: true,
      })

      listaFinal.push({
        ...listaFisica[1],
        tipo: 'saida',
      })
    }
  }

  // Se não aplicou automático (por ter 4 batidas, ou ser dia sem intervalo, ou não englobar o intervalo):
  if (!aplicarIntervaloAutomatico) {
    const tiposOrdem: ('entrada' | 'inicio_intervalo' | 'retorno_intervalo' | 'saida')[] = [
      'entrada',
      'inicio_intervalo',
      'retorno_intervalo',
      'saida',
    ]

    listaFisica.forEach((item, idx) => {
      listaFinal.push({
        ...item,
        tipo: item.tipo === 'avulsa' ? tiposOrdem[idx % tiposOrdem.length] : item.tipo,
      })
    })
  }

  // Cálculo de minutos trabalhados por blocos de entrada/saída
  let minutosTrabalhados = 0
  let minutosTrabalhadosAntesDaEntrada = 0

  if (aplicarIntervaloAutomatico) {
    // Bloco 1: Entrada até Início do Intervalo
    const ent1 = timeStringToMinutes(listaFinal[0].horario)
    let int1 = timeStringToMinutes(listaFinal[1].horario)
    if (int1 < ent1 || (ehNoturno && int1 < ent1)) {
      int1 += 24 * 60
    }
    const bloco1 = Math.max(0, int1 - ent1)

    // Bloco 2: Retorno do Intervalo até Saída
    let int2 = timeStringToMinutes(listaFinal[2].horario)
    let sai = timeStringToMinutes(listaFinal[3].horario)
    if (int2 < ent1 || (ehNoturno && int2 < ent1)) {
      int2 += 24 * 60
    }
    if (sai < int2 || (ehNoturno && sai < int2)) {
      sai += 24 * 60
    }
    const bloco2 = Math.max(0, sai - int2)

    minutosTrabalhados = bloco1 + bloco2
  } else {
    // Emparelhamento em blocos (entrada→saída, entrada→saída, ...), SEM misturar blocos:
    // o intervalo em aberto entre um par e o próximo (ex.: 07:00–09:00 entre uma entrada
    // extraordinária e a entrada da jornada) NÃO é tempo trabalhado — é descontado da presença.
    // Ex. válido (ID 5, terça): 06:00→07:00 | 09:00→18:00 com intervalo 12:00–13:30
    //   = presença 9h − intervalo 1h30 = 7h30 dentro da jornada + 1h extraordinária = 8h30 total.
    const blocos: { inicio: number; fim: number }[] = []
    for (let i = 0; i + 1 < listaFinal.length; i += 2) {
      const tInicio = timeStringToMinutes(listaFinal[i].horario)
      let tFim = timeStringToMinutes(listaFinal[i + 1].horario)

      if (tFim < tInicio || (ehNoturno && i === 0 && tFim < tInicio)) {
        tFim += 24 * 60
      }

      if (tFim > tInicio) {
        blocos.push({ inicio: tInicio, fim: tFim })
      }
    }

    // Soma efetiva por fatias: sobre cada minuto de presença, subtrai o intervalo
    // CONTRATUAL coberto (12:00–13:30). Só desconta a fração do intervalo que cai
    // efetivamente dentro de um bloco de presença — sem desconto duplicado.
    let presencaTotal = 0
    let intervaloCoberto = 0
    for (const bloco of blocos) {
      presencaTotal += bloco.fim - bloco.inicio
      if (temIntervaloConfigurado && duracaoIntervaloMin > 0) {
        const intersecao = Math.min(bloco.fim, intFimMin) - Math.max(bloco.inicio, intIniMin)
        if (intersecao > 0) {
          intervaloCoberto += intersecao
        }
      }
    }
    minutosTrabalhados = Math.max(0, presencaTotal - intervaloCoberto)

    // Trabalho extraordinário ANTES da entrada prevista (blocos que terminam até a entrada):
    // permanece contabilizado no total trabalhado, mas é reportado à parte para o banco de
    // horas, evitando que a primeira batida antecipada gere hora extra integral por engano.
    if (horaEntradaRef) {
      const minEntradaPrev = timeStringToMinutes(horaEntradaRef)
      for (const bloco of blocos) {
        if (bloco.fim <= minEntradaPrev) {
          minutosTrabalhadosAntesDaEntrada += bloco.fim - bloco.inicio
        }
      }
    }
  }

  // É incompleto se o número de batidas REAIS (físicas/ajustes) for ímpar
  const isIncompleto = totalBatidasReais % 2 !== 0

  // Combina listaFinal com as marcações anuladas para exibição visual auditável
  // As marcações anuladas NÃO entram no cálculo de minutosTrabalhados nem no isIncompleto
  const todasMarcacoesComAnuladas = [...listaFinal, ...marcacoesAnuladasAuditaveis].sort((a, b) => {
    return timeStringToMinutes(a.horario) - timeStringToMinutes(b.horario)
  })

  return {
    minutosTrabalhados,
    todasMarcacoes: todasMarcacoesComAnuladas,
    isIncompleto,
    intervaloAutomaticoAplicado: aplicarIntervaloAutomatico,
    intervaloInfo,
    minutosTrabalhadosAntesDaEntrada:
      minutosTrabalhadosAntesDaEntrada > 0 ? minutosTrabalhadosAntesDaEntrada : undefined,
  }
}

/**
 * HOTFIX 07C.8D.1 — Hora atual no fuso America/Sao_Paulo, em minutos desde 00:00 (0–1439).
 * Sem datas/horários fixos no código (Intl). Réplica do auxiliar homologado em
 * totaisRodapeEspelho.ts (agoraMinutosSP), mantido interno aqui para evitar
 * dependência circular com os serviços de tela/PDF.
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
 * HOTFIX 07C.8D.1 — Data de hoje no fuso America/Sao_Paulo (YYYY-MM-DD), via Intl.
 */
function hojeISOBrasil(): string {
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

/**
 * HOTFIX 07C.8D.1 — A jornada do dia atual está concluída?
 *
 * Réplica INTERNA da regra homologada no Espelho de Ponto/PDF
 * (jornadaDoDiaConcluida em totaisRodapeEspelho.ts) — replicada aqui na origem
 * do cálculo para NÃO criar dependência circular com os serviços de tela/PDF:
 *   - Folga/feriado: concluído quando há qualquer batida (trabalho em folga é
 *     apurável; folga sem batida não gera saldo);
 *   - Dia de trabalho EM ANDAMENTO (agora < fim previsto do dia): NÃO
 *     concluído — não gera crédito/débito definitivo. Quando o intervalo foi
 *     batido mas o retorno ainda não, o fim efetivo do dia passa a ser o
 *     retorno previsto do intervalo;
 *   - Depois do fim previsto (agora >= limite): a sequência de marcações
 *     decide — existe 'saida' válida APÓS o último 'retorno_intervalo'
 *     ([ent, sai, ret, sai] fecha) ou 'saida' em posição ímpar sem intervalo
 *     ([ent, sai]) => concluída; sem saída registrada => apuração provisória
 *     do dia expirado entra como concluída.
 */
function jornadaDoDiaConcluidaInterna(params: {
  jornadaVigente: Jornada | null
  diaSigla: DiaSemanaSigla
  ehDiaFolga: boolean
  ehFeriado: boolean
  minutosTrabalhados: number
  todasMarcacoes: MarcacaoInterpreta[]
  agoraMinutos: number
}): boolean {
  const {
    jornadaVigente,
    diaSigla,
    ehDiaFolga,
    ehFeriado,
    minutosTrabalhados,
    todasMarcacoes,
    agoraMinutos,
  } = params

  if (ehDiaFolga || ehFeriado) {
    return (minutosTrabalhados || 0) > 0
  }

  // 1. Guarda pelo relógio: antes do fim previsto do dia a jornada está em andamento.
  const horario = jornadaVigente ? getHorarioDiaJornada(jornadaVigente, diaSigla) : null
  if (horario && horario.ativo && horario.hora_saida) {
    const validasMarcacoes = (todasMarcacoes || []).filter((m) => !m.anulado && m.tipo !== 'avulsa')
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
  const validas = (todasMarcacoes || []).filter((m) => !m.anulado && m.tipo !== 'avulsa')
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
 * Constrói o Espelho de Ponto completo de um funcionário para uma dada competência (ano/mês)
 */
export function construirEspelhoMensal(params: {
  ano: number
  mes: number // 1 a 12
  jornadaAtual: Jornada | null
  historicoJornadas: { data_inicio: string; data_fim?: string; jornada: Jornada }[]
  registrosMes: RegistroHorario[]
  tratamentosMes: TratamentoPonto[]
  ausenciasMes: Ausencia[]
  feriasMes: Ferias[]
  feriados?: Feriado[]
}): {
  dias: DiaEspelhoCalculado[]
  resumo: ResumoEspelhoMensal
} {
  const {
    ano,
    mes,
    jornadaAtual,
    historicoJornadas,
    registrosMes,
    tratamentosMes,
    ausenciasMes,
    feriasMes,
    feriados = [],
  } = params

  // Determina número de dias no mês
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  const dias: DiaEspelhoCalculado[] = []

  // Agrupa registros por data no Brasil (YYYY-MM-DD)
  const registrosPorDia = new Map<string, RegistroHorario[]>()
  for (const reg of registrosMes) {
    const dataKey = reg.timestamp_utc ? getSPDateFromUtc(reg.timestamp_utc) : reg.data_utc
    if (!registrosPorDia.has(dataKey)) {
      registrosPorDia.set(dataKey, [])
    }
    registrosPorDia.get(dataKey)!.push(reg)
  }

  // Agrupa tratamentos por data (YYYY-MM-DD)
  const tratamentosPorDia = new Map<string, TratamentoPonto[]>()
  for (const trat of tratamentosMes) {
    const dataKey = trat.data_registro || trat.data_tratamento?.slice(0, 10)
    if (dataKey) {
      if (!tratamentosPorDia.has(dataKey)) {
        tratamentosPorDia.set(dataKey, [])
      }
      tratamentosPorDia.get(dataKey)!.push(trat)
    }
  }

  let totalDiasTrabalhados = 0
  let totalDiasFolga = 0
  let totalDiasFeriado = 0
  let previstoTotalMinutos = 0
  let realizadoTotalMinutos = 0
  let horasExtrasMinutos = 0
  let horasFaltasMinutos = 0
  let totalBancoCreditoMinutos = 0
  let totalBancoDebitoMinutos = 0
  let totalVariacoesDebitoMinutos = 0
  let totalExtraAntesJornadaMinutos = 0
  let totalOcorrencias = 0
  let totalMarcacoesIncompletas = 0
  let totalAtestados = 0
  let totalAtrasos = 0

  for (let dia = 1; dia <= ultimoDia; dia++) {
    const padDia = String(dia).padStart(2, '0')
    const padMes = String(mes).padStart(2, '0')
    const dataStr = `${ano}-${padMes}-${padDia}`
    const diaSigla = getDiaSemanaSigla(dataStr)
    const diaSemanaLabel = getDiaSemanaLabel(diaSigla)

    // Detectar Feriado neste dia (recorrente todo ano ou data específica deste ano)
    const feriadoMatch = feriados.find((f) => {
      if (f.ativo === false) return false
      const fData = f.data ? f.data.slice(0, 10) : ''
      if (f.recorrente) {
        // Compara dia e mês (ex: "-10-12")
        return fData.slice(4) === dataStr.slice(4)
      }
      return fData === dataStr
    })
    const ehFeriado = Boolean(feriadoMatch)
    const feriadoDescricao = feriadoMatch ? feriadoMatch.nome : undefined

    if (ehFeriado) {
      totalDiasFeriado++
    }

    // Resolve qual jornada estava vigente nesta data específica
    let jornadaVigente: Jornada | null = jornadaAtual
    if (historicoJornadas && historicoJornadas.length > 0) {
      // Find history entry covering this date
      const match = historicoJornadas.find((h) => {
        const ini = h.data_inicio ? h.data_inicio.slice(0, 10) : ''
        const fim = h.data_fim ? h.data_fim.slice(0, 10) : '9999-12-31'
        return dataStr >= ini && dataStr <= fim
      })
      if (match && match.jornada) {
        jornadaVigente = match.jornada
      }
    }

    // Se é feriado, previstoMin é ZERO (não exige trabalho da jornada)
    const jornadaPrevistaMin = calcularPrevistoJornada(jornadaVigente, diaSigla)
    const previstoMin = ehFeriado ? 0 : jornadaPrevistaMin
    const ehDiaFolga = !ehFeriado && previstoMin === 0

    if (ehDiaFolga) {
      totalDiasFolga++
    }

    // Registros e tratamentos do dia
    const regsDoDia = registrosPorDia.get(dataStr) || []
    const tratamentosDoDia = tratamentosPorDia.get(dataStr) || []

    // Calcula realizado (considerando intervalo automático para a jornada individual vigente e dia da semana)
    const {
      minutosTrabalhados,
      todasMarcacoes,
      isIncompleto,
      intervaloAutomaticoAplicado,
      intervaloInfo,
      minutosTrabalhadosAntesDaEntrada,
    } = calcularHorasRealizadas(regsDoDia, tratamentosDoDia, jornadaVigente, {
      ehDiaFolga: ehDiaFolga || ehFeriado,
      diaSigla,
    })

    if (minutosTrabalhados > 0) {
      totalDiasTrabalhados++
    }

    const diferencaMinutos = minutosTrabalhados - previstoMin
    previstoTotalMinutos += previstoMin
    realizadoTotalMinutos += minutosTrabalhados

    if (diferencaMinutos > 0) {
      horasExtrasMinutos += diferencaMinutos
    } else if (diferencaMinutos < 0 && !ehDiaFolga && !ehFeriado) {
      horasFaltasMinutos += Math.abs(diferencaMinutos)
    }

    // Detectar Férias neste dia
    const feriasMatch = feriasMes.find((f) => {
      const ini = f.data_inicio ? f.data_inicio.slice(0, 10) : ''
      const fim = f.data_fim ? f.data_fim.slice(0, 10) : ''
      return dataStr >= ini && dataStr <= fim
    })

    // Detectar Ausências neste dia (em feriado ausência/atestado não é exigido)
    const ausenciaMatch = !ehFeriado
      ? ausenciasMes.find((a) => {
          const ini = a.data_inicio ? a.data_inicio.slice(0, 10) : ''
          const fim = a.data_fim ? a.data_fim.slice(0, 10) : ini
          return dataStr >= ini && dataStr <= fim
        })
      : undefined

    const ocorrencias: DiaEspelhoCalculado['ocorrencias'] = []

    // Feriado: se não houve batida, NÃO gera ocorrência de marcação incompleta nem falta
    if (isIncompleto && (!ehFeriado || minutosTrabalhados > 0)) {
      totalMarcacoesIncompletas++
      totalOcorrencias++
      ocorrencias.push({
        tipo: 'marcacao_incompleta',
        descricao: 'Marcação ímpar/incompleta (falta batida de saída ou retorno)',
        severidade: 'atencao',
      })
    }

    if (feriasMatch) {
      ocorrencias.push({
        tipo: 'ferias',
        descricao: 'Em período de férias',
        severidade: 'baixo',
        justificado: true,
      })
    }

    if (ausenciaMatch) {
      totalOcorrencias++
      const ehAtestado = ausenciaMatch.categoria === 'atestado'
      const ehAbonada = ausenciaMatch.situacao === 'abonada'
      const ehJustificada = ausenciaMatch.situacao === 'justificada' || ehAtestado
      if (ehAtestado) {
        totalAtestados++
      }

      const docExpand = (ausenciaMatch as any).expand?.documentos
      ocorrencias.push({
        tipo: ehAtestado ? 'atestado' : 'ausencia',
        descricao: `${ehAtestado ? 'Atestado médico' : `Ausência (${ausenciaMatch.categoria.replace('_', ' ')})`}: ${ausenciaMatch.justificativa || 'Registrada'}`,
        severidade: ehAbonada || ehAtestado ? 'baixo' : ehJustificada ? 'atencao' : 'alerta',
        justificado: ehJustificada || ehAbonada,
        atestadoId: docExpand?.id,
        atestadoNome: docExpand?.nome,
        atestadoArquivo: docExpand?.arquivo,
      })
    }

    // --- REGRAS DO USUÁRIO 2 E 3: CRÉDITO BANCO DE HORAS PÓS-SAÍDA PREVISTA E TOLERÂNCIA DE 10 MIN NA ENTRADA ---
    const diaConfig = getHorarioDiaJornada(jornadaVigente, diaSigla)
    const horaEntradaPrevista = diaConfig?.hora_entrada || jornadaVigente?.hora_entrada || ''
    const horaSaidaPrevista = diaConfig?.hora_saida || jornadaVigente?.hora_saida || ''
    const horaIniIntPrevista =
      diaConfig?.hora_inicio_intervalo || jornadaVigente?.hora_inicio_intervalo || ''
    const horaRetIntPrevista =
      diaConfig?.hora_retorno_intervalo || jornadaVigente?.hora_retorno_intervalo || ''
    const ehNoturno = Boolean(
      diaConfig?.atravessa_meia_noite || jornadaVigente?.atravessa_meia_noite,
    )

    let horarioPrevistoFormatado = ehFeriado
      ? `Feriado — ${feriadoDescricao || 'Feriado'}`
      : 'Folga'
    let cargaPrevistaFormatada = ''

    if (!ehDiaFolga && !ehFeriado) {
      if (horaEntradaPrevista && horaSaidaPrevista) {
        horarioPrevistoFormatado = `${horaEntradaPrevista.slice(0, 5)} - ${horaSaidaPrevista.slice(0, 5)}`
      } else if (horaEntradaPrevista) {
        horarioPrevistoFormatado = `A partir das ${horaEntradaPrevista.slice(0, 5)}`
      } else {
        horarioPrevistoFormatado = minutesToTimeString(previstoMin)
      }

      if (previstoMin > 0) {
        cargaPrevistaFormatada = `carga ${minutesToHoursText(previstoMin)}`
      }
    }

    let horasBancoCreditoMinutos = 0
    let horasBancoDebitoMinutos = 0
    let atrasoMinutos = 0
    let entradaTolerada = false

    const marcacoesValidas = todasMarcacoes.filter((m) => !m.anulado)

    // --- HOTFIX 07C.8D.1 — ELEGIBILIDADE TEMPORAL DA APURAÇÃO ---
    // Fonte: relógio atual no fuso America/Sao_Paulo (Intl, sem datas fixas).
    // Réplica da regra de elegibilidade já homologada no Espelho de Ponto/PDF
    // (totaisRodapeEspelho.ts), aplicada aqui na ORIGEM do cálculo:
    //   - Dia FUTURO (data > hoje): NUNCA apurável — nenhum crédito/débito
    //     definitivo (horasBancoCreditoMinutos = 0, horasBancoDebitoMinutos = 0);
    //   - Dia ATUAL com jornada EM ANDAMENTO: marcações e ocorrências legítimas
    //     (atraso, variação, marcação incompleta) permanecem visíveis, mas sem
    //     crédito/débito definitivo e sem falta integral;
    //   - Jornada CONCLUÍDA (hoje) e dias PASSADOS: regras existentes normais.
    const hojeStr = hojeISOBrasil()
    const agoraMinutos = agoraMinutosSaoPaulo()
    const diaApuravel =
      dataStr <= hojeStr &&
      (dataStr < hojeStr ||
        jornadaDoDiaConcluidaInterna({
          jornadaVigente,
          diaSigla,
          ehDiaFolga,
          ehFeriado,
          minutosTrabalhados,
          todasMarcacoes,
          agoraMinutos,
        }))

    // 1. Tolerância de 10 minutos na entrada (Regra 3)
    // Se o funcionário tem horário de entrada previsto e realizou marcações válidas:
    if (!ehDiaFolga && !ehFeriado && horaEntradaPrevista && marcacoesValidas.length > 0) {
      const primeiraMarcacao = marcacoesValidas[0]
      const minEntradaReal = timeStringToMinutes(primeiraMarcacao.horario)
      const minEntradaPrev = timeStringToMinutes(horaEntradaPrevista)

      if (minEntradaReal > minEntradaPrev) {
        const diferencaEntrada = minEntradaReal - minEntradaPrev
        if (diferencaEntrada <= 10) {
          // Até 10 minutos de atraso: DENTRO DA TOLERÂNCIA
          // NÃO gera ocorrência de atraso/débito
          entradaTolerada = true
        } else {
          // Acima de 10 minutos: REGISTRAR OCORRÊNCIA DE ATRASO com o excedente (ou valor total do atraso)
          atrasoMinutos = diferencaEntrada
          totalAtrasos++
          totalOcorrencias++
          ocorrencias.push({
            tipo: 'atraso',
            descricao: `Atraso na entrada (${primeiraMarcacao.horario} vs previsto ${horaEntradaPrevista.slice(0, 5)}: +${diferencaEntrada}m - tolerância de 10m excedida)`,
            severidade: diferencaEntrada > 30 ? 'alerta' : 'atencao',
            minutos: diferencaEntrada,
          })
          // HOTFIX 07C.8D.1: o atraso permanece como OCORRÊNCIA visível;
          // o débito definitivo só é gerado em dia/jornada apurável.
          if (diaApuravel) {
            horasBancoDebitoMinutos += diferencaEntrada
          }
        }
      }
    }

    // 1.b CLÁUSULA 5 DO ACORDO (art. 58 §1º CLT) — variações das DEMAIS marcações
    // (início do intervalo, retorno do intervalo e saída antecipada):
    // - até 5 minutos por marcação são tolerados, observado o teto de 10 minutos de variações por dia;
    // - ultrapassados os limites, o tempo computável é apurado INTEGRALMENTE;
    // - a saída ALÉM da prevista NUNCA é suprimida (permanece como hora extra/crédito),
    //   não existindo tolerância geral de 10 minutos na saída para apagar horas extras.
    let variacoesToleradasMinutos = 0
    let variacoesDebitoMinutos = 0
    let ocorrenciasVariacaoCount = 0

    if (
      !ehDiaFolga &&
      !ehFeriado &&
      !ehNoturno &&
      marcacoesValidas.length >= 2 &&
      previstoMin > 0
    ) {
      const prevIniInt = timeStringToMinutes(horaIniIntPrevista)
      const prevRetInt = timeStringToMinutes(horaRetIntPrevista)
      const prevSaida = timeStringToMinutes(horaSaidaPrevista)

      const candidatosVariacao: {
        rotulo: string
        variacao: number
      }[] = []

      for (const m of marcacoesValidas) {
        if (m.automatico) continue
        const minReal = timeStringToMinutes(m.horario)
        if (m.tipo === 'inicio_intervalo' && prevIniInt > 0 && minReal < prevIniInt) {
          // Antecipou o início do intervalo (parou antes do previsto)
          candidatosVariacao.push({
            rotulo: `início do intervalo (${m.horario} vs previsto ${horaIniIntPrevista.slice(0, 5)})`,
            variacao: prevIniInt - minReal,
          })
        } else if (m.tipo === 'retorno_intervalo' && prevRetInt > 0 && minReal > prevRetInt) {
          // Retornou tarde do intervalo (almoço mais longo que o previsto)
          candidatosVariacao.push({
            rotulo: `retorno do intervalo (${m.horario} vs previsto ${horaRetIntPrevista.slice(0, 5)})`,
            variacao: minReal - prevRetInt,
          })
        } else if (m.tipo === 'saida' && prevSaida > 0 && minReal < prevSaida) {
          // Saiu antes do previsto
          candidatosVariacao.push({
            rotulo: `saída (${m.horario} vs previsto ${horaSaidaPrevista.slice(0, 5)})`,
            variacao: prevSaida - minReal,
          })
        }
      }

      if (candidatosVariacao.length > 0) {
        const toleradas: { rotulo: string; variacao: number }[] = []
        let somaToleradas = 0

        for (const candidato of candidatosVariacao) {
          if (candidato.variacao <= 5) {
            toleradas.push(candidato)
            somaToleradas += candidato.variacao
          } else {
            // Variação acima de 5 minutos na marcação: apura INTEGRALMENTE
            variacoesDebitoMinutos += candidato.variacao
            ocorrenciasVariacaoCount++
            ocorrencias.push({
              tipo: 'variacao_marcacao',
              descricao: `Variação acima da tolerância de 5 min na ${candidato.rotulo} — ${candidato.variacao} min computados integralmente`,
              severidade: 'atencao',
              minutos: candidato.variacao,
            })
          }
        }

        if (somaToleradas > 10) {
          // Teto diário de 10 minutos de variações excedido: tudo vira tempo integral
          for (const tolerada of toleradas) {
            variacoesDebitoMinutos += tolerada.variacao
            ocorrenciasVariacaoCount++
            ocorrencias.push({
              tipo: 'variacao_marcacao',
              descricao: `Limite diário de 10 min de variações excedido — ${tolerada.rotulo}: ${tolerada.variacao} min computados integralmente`,
              severidade: 'atencao',
              minutos: tolerada.variacao,
            })
          }
          variacoesToleradasMinutos = 0
        } else {
          variacoesToleradasMinutos = somaToleradas
        }
      }
    }

    if (variacoesDebitoMinutos > 0) {
      // HOTFIX 07C.8D.1: as ocorrências de variação seguem visíveis; o débito
      // definitivo só é gerado em dia/jornada apurável.
      if (diaApuravel) {
        horasBancoDebitoMinutos += variacoesDebitoMinutos
        totalVariacoesDebitoMinutos += variacoesDebitoMinutos
      } else {
        variacoesDebitoMinutos = 0
      }
      totalOcorrencias += ocorrenciasVariacaoCount
    }

    // 2. Crédito de Banco de Horas pós-saída prevista e antecedência na entrada (Regra atualizada)
    // - Trabalho após o horário de saída previsto continua gerando crédito de banco de horas normalmente.
    // - Chegar antes da entrada prevista NÃO gera crédito por padrão (< 30 min é ignorado no banco).
    // - EXCEÇÃO: se o colaborador iniciar 30 minutos ou mais antes da entrada prevista (ex: previsto 08:00,
    //   primeira batida <= 07:30), esse tempo antecipado conta como crédito de banco de horas (do horário da batida até o previsto).
    // - Em feriados com trabalho: crédito integral de todas as horas trabalhadas.
    // - Em dias de folga / DSR com trabalho: crédito integral de todas as horas trabalhadas.

    let horasBancoCreditoPosSaidaMinutos = 0
    let horasBancoCreditoAntecipacaoMinutos = 0

    if (diaApuravel && ehFeriado && minutosTrabalhados > 0) {
      horasBancoCreditoMinutos = minutosTrabalhados
    } else if (diaApuravel && ehDiaFolga && minutosTrabalhados > 0) {
      horasBancoCreditoMinutos = minutosTrabalhados
    } else if (diaApuravel && !ehDiaFolga && !ehFeriado && marcacoesValidas.length >= 2) {
      const minEntradaPrev = timeStringToMinutes(horaEntradaPrevista)
      let minSaidaPrev = timeStringToMinutes(horaSaidaPrevista)

      // a) Crédito por Trabalho Pós-Saída Prevista:
      if (horaSaidaPrevista) {
        const ultimaMarcacao = marcacoesValidas[marcacoesValidas.length - 1]
        let minSaidaReal = timeStringToMinutes(ultimaMarcacao.horario)

        if (ehNoturno || minSaidaPrev < minEntradaPrev) {
          minSaidaPrev += 24 * 60
          if (minSaidaReal < minEntradaPrev) {
            minSaidaReal += 24 * 60
          }
        }

        if (minSaidaReal > minSaidaPrev) {
          horasBancoCreditoPosSaidaMinutos = minSaidaReal - minSaidaPrev
        }
      }

      // b) Crédito por Antecedência na Entrada (Regra dos 30 minutos, compatível com batidas múltiplas):
      // O crédito considera APENAS o tempo efetivamente trabalhado fora da jornada (blocos de
      // presença que terminam até a entrada prevista) — nunca o intervalo livre entre a chegada
      // antecipada e o início da jornada. Ex.: batidas 06:00 e 07:00 com jornada às 09:00
      // creditam 1h (trabalho extraordinário real), e não as 3h de antecipação bruta.
      if (horaEntradaPrevista) {
        const minExtraAntesJornada = minutosTrabalhadosAntesDaEntrada || 0

        if (minExtraAntesJornada > 0 && minExtraAntesJornada >= 30) {
          horasBancoCreditoAntecipacaoMinutos = minExtraAntesJornada
          ocorrencias.push({
            tipo: 'extra',
            descricao: `Trabalho extraordinário antes da entrada prevista (+${minExtraAntesJornada}m) — crédito apenas do tempo efetivamente trabalhado fora da jornada`,
            severidade: 'baixo',
            minutos: minExtraAntesJornada,
          })
        } else {
          const primeiraMarcacao = marcacoesValidas[0]
          const minEntradaReal = timeStringToMinutes(primeiraMarcacao.horario)

          if (minEntradaReal < minEntradaPrev) {
            const minutosAntecipados = minEntradaPrev - minEntradaReal
            if (minutosAntecipados >= 30 && minExtraAntesJornada <= 0) {
              horasBancoCreditoAntecipacaoMinutos = minutosAntecipados
              ocorrencias.push({
                tipo: 'extra',
                descricao: `Entrada antecipada (${primeiraMarcacao.horario} vs previsto ${horaEntradaPrevista.slice(0, 5)}: +${minutosAntecipados}m) — antecipação ≥30min`,
                severidade: 'baixo',
                minutos: minutosAntecipados,
              })
            }
          }
        }
      }

      const totalCreditoDia = horasBancoCreditoPosSaidaMinutos + horasBancoCreditoAntecipacaoMinutos

      if (totalCreditoDia > 0) {
        horasBancoCreditoMinutos = totalCreditoDia
      } else if (diferencaMinutos > 0) {
        // Caso haja saldo positivo de horas extras decorrente de outra dinâmica (ex: supressão de intervalo)
        // apenas se o saldo do dia for estritamente positivo
        horasBancoCreditoMinutos = diferencaMinutos
      }
    } else if (diaApuravel && diferencaMinutos > 0) {
      horasBancoCreditoMinutos = diferencaMinutos
    }

    if (minutosTrabalhadosAntesDaEntrada && minutosTrabalhadosAntesDaEntrada > 0) {
      totalExtraAntesJornadaMinutos += minutosTrabalhadosAntesDaEntrada
    }

    if (horasBancoCreditoMinutos > 0) {
      totalBancoCreditoMinutos += horasBancoCreditoMinutos
    }
    if (horasBancoDebitoMinutos > 0) {
      totalBancoDebitoMinutos += horasBancoDebitoMinutos
    }

    // Se é dia de trabalho, sem ausência/férias e sem nenhuma batida:
    // HOTFIX 07C.8D.1: falta integral apenas em dia/jornada APURÁVEL —
    // dia futuro e dia atual em andamento ficam sem débito definitivo.
    if (
      !ehDiaFolga &&
      !ehFeriado &&
      marcacoesValidas.length === 0 &&
      !feriasMatch &&
      !ausenciaMatch &&
      diaApuravel
    ) {
      totalOcorrencias++
      ocorrencias.push({
        tipo: 'ausencia',
        descricao: 'Sem marcações registradas no dia de trabalho previsto',
        severidade: 'alerta',
      })
      horasBancoDebitoMinutos += previstoMin
      totalBancoDebitoMinutos += previstoMin
    }

    if (ehFeriado && minutosTrabalhados > 0) {
      totalOcorrencias++
      ocorrencias.push({
        tipo: 'folga_trabalhada',
        descricao: `Trabalho em dia de feriado — ${feriadoDescricao || 'Feriado'} (${minutesToHoursText(minutosTrabalhados)}) - crédito integral de banco de horas`,
        severidade: 'atencao',
      })
    } else if (ehDiaFolga && minutosTrabalhados > 0) {
      totalOcorrencias++
      ocorrencias.push({
        tipo: 'folga_trabalhada',
        descricao: `Trabalho em dia de folga / DSR (${minutesToHoursText(minutosTrabalhados)}) - crédito de banco de horas`,
        severidade: 'atencao',
      })
    }

    dias.push({
      data: dataStr,
      diaSemana: diaSigla,
      diaSemanaLabel,
      diaNumero: dia,
      jornadaPrevista: jornadaVigente,
      previstoMinutos: previstoMin,
      previstoFormatado: ehDiaFolga
        ? 'Folga'
        : ehFeriado
          ? `Feriado — ${feriadoDescricao || 'Feriado'}`
          : horarioPrevistoFormatado,
      horarioPrevistoFormatado,
      cargaPrevistaFormatada,
      ehDiaFolga,
      ehFeriado,
      feriadoDescricao,
      marcacoesOriginais: regsDoDia,
      tratamentosDoDia,
      todasMarcacoes,
      intervaloAutomaticoAplicado,
      intervaloInfo,
      realizadoMinutos: minutosTrabalhados,
      realizadoFormatado: minutesToTimeString(minutosTrabalhados),
      diferencaMinutos,
      diferencaFormatada: minutesToSignedString(diferencaMinutos),
      horasBancoCreditoMinutos,
      horasBancoCreditoFormatado:
        horasBancoCreditoMinutos > 0
          ? `+${minutesToTimeString(horasBancoCreditoMinutos)}`
          : '00:00',
      horasBancoCreditoPosSaidaMinutos:
        horasBancoCreditoPosSaidaMinutos > 0 ? horasBancoCreditoPosSaidaMinutos : undefined,
      horasBancoCreditoAntecipacaoMinutos:
        horasBancoCreditoAntecipacaoMinutos > 0 ? horasBancoCreditoAntecipacaoMinutos : undefined,
      horasBancoDebitoMinutos,
      horasBancoDebitoFormatado:
        horasBancoDebitoMinutos > 0 ? `-${minutesToTimeString(horasBancoDebitoMinutos)}` : '00:00',
      atrasoMinutos,
      entradaTolerada,
      variacoesToleradasMinutos:
        variacoesToleradasMinutos > 0 ? variacoesToleradasMinutos : undefined,
      variacoesDebitoMinutos: variacoesDebitoMinutos > 0 ? variacoesDebitoMinutos : undefined,
      minutosExtraAntesJornadaMinutos:
        minutosTrabalhadosAntesDaEntrada && minutosTrabalhadosAntesDaEntrada > 0
          ? minutosTrabalhadosAntesDaEntrada
          : undefined,
      ocorrencias,
      temAtestado: Boolean(ausenciaMatch && ausenciaMatch.categoria === 'atestado'),
      temFerias: Boolean(feriasMatch),
      temAusencia: Boolean(ausenciaMatch),
    })
  }

  const resumo: ResumoEspelhoMensal = {
    totalDiasNoMes: ultimoDia,
    totalDiasTrabalhados,
    totalDiasFolga,
    totalDiasFeriado,
    previstoTotalMinutos,
    realizadoTotalMinutos,
    saldoTotalMinutos: realizadoTotalMinutos - previstoTotalMinutos,
    horasExtrasMinutos,
    horasFaltasMinutos,
    totalBancoCreditoMinutos,
    totalBancoDebitoMinutos,
    totalVariacoesDebitoMinutos:
      totalVariacoesDebitoMinutos > 0 ? totalVariacoesDebitoMinutos : undefined,
    totalExtraAntesJornadaMinutos:
      totalExtraAntesJornadaMinutos > 0 ? totalExtraAntesJornadaMinutos : undefined,
    totalOcorrencias,
    totalMarcacoesIncompletas,
    totalAtestados,
    totalAtrasos,
  }

  return { dias, resumo }
}
