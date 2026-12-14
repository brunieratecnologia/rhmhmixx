/**
 * PDF do Espelho de Ponto (individual e coletivo)
 * Padrão de src/services/pdfHorasExtras.ts: jsPDF + jspdf-autotable, A4, identidade MH MIXX (preto/dourado/roxo).
 * Texto preto em fundo branco (impressão); acentos dourado/roxo só no cabeçalho.
 *
 * Fonte dos dados de ajuste: os TratamentoPonto já interpretados pelo motor do espelho
 * (MarcacaoInterpreta.tratamento / horarioOriginal / motivoCorrecao / motivoAnulacao),
 * sem nova consulta ao banco.
 *
 * Paginação (rígida):
 * - TODA página reserva TOP_CONTEUDO no topo (cabeçalho carimbado depois, em todas as páginas) e
 *   MARGEM_INFERIOR no pé (rodapé paginado carimbado depois).
 * - Todo autoTable recebe margin completo (top/bottom) — margem parcial fazia o bloco de totalizadores
 *   iniciar em y≈0 na página nova, sendo sobreposto pelo cabeçalho/título.
 * - Espaço disponível é verificado ANTES de cada bloco (título, resumo, ajustes, assinaturas) usando a
 *   posição final EFETIVA (lastAutoTable.finalY), nunca contagem fixa de linhas.
 * - O bloco RESUMO DA APURAÇÃO é atômico: nunca é dividido entre páginas.
 *
 * HOTFIX 07C.8C.2 — dias futuros / jornada em andamento / apuração parcial:
 * - Dias FUTUROS de trabalho: traço em Realizado e Diferença, "FUTURO" em
 *   Ocorrências — sem falta, atraso nem débito (classificação de elegibilidade
 *   espelha os critérios de src/services/totaisRodapeEspelho.ts, que não exporta
 *   os auxiliares de estado);
 * - Dia atual EM ANDAMENTO (antes do fim previsto): traço na Diferença,
 *   "EM ANDAMENTO" em Ocorrências — marcação incompleta não é irregularidade;
 * - Dia atual com horário previsto encerrado e marcações incompletas:
 *   "PENDENTE DE CONFERÊNCIA" — sem inventar marcações nem débito definitivo;
 * - Folgas e feriados preservam a identificação correspondente (sem débitos fictícios);
 * - Dias passados: regras existentes preservadas.
 * - Data/hora atuais sempre em America/Sao_Paulo (Intl), nunca fixadas no código;
 * - Todas as páginas de continuação ganham reidentificação (nome completo +
 *   matrícula + competência);
 * - Competência em andamento exibe a mensagem de APURAÇÃO PARCIAL junto ao resumo.
 */
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import type { Funcionario, Empresa, DiaSemanaSigla } from '@/types/rh'
import type {
  DiaEspelhoCalculado,
  ResumoEspelhoMensal,
  MarcacaoInterpreta,
} from '@/lib/calculoHoras'
import {
  minutesToSignedString,
  minutesToTimeString,
  getHorarioDiaJornada,
  timeStringToMinutes,
} from '@/lib/calculoHoras'
import pb from '@/lib/pocketbase/client'
import { resumirTotaisRodape } from '@/services/totaisRodapeEspelho'

const DOURADO_RGB = { r: 212, g: 175, b: 55 } // #D4AF37
const ROXO_RGB = { r: 124, g: 58, b: 237 } // #7C3AED
// jspdf-autotable espera tuplas [r,g,b] no estilo Color — objetos com chaves r/g/b falham no typecheck
const DOURADO_TUPLE = [DOURADO_RGB.r, DOURADO_RGB.g, DOURADO_RGB.b] as [number, number, number]

const EMPRESA_PADRAO = 'MH MIXX AÇAÍ E FRUTAS CONGELADAS'

/** Primeira linha útil do conteúdo: abaixo do cabeçalho (faixa + nome + título + competência). */
const TOP_CONTEUDO = 29
/** Espaço reservado ao rodapé paginado em TODAS as páginas. */
const MARGEM_INFERIOR = 16
/** Altura do bloco legenda + assinaturas (reservada antes de desenhá-lo). */
const ALTURA_BLOCO_ASSINATURA = 32
/** Altura do bloco RESUMO DA APURAÇÃO (título + tabela de 2 linhas) — usado na checagem de espaço. */
const ALTURA_BLOCO_RESUMO = 26
/** Espaço extra reservado à mensagem de apuração parcial (até 2 linhas), quando aplicável. */
const ALTURA_MENSAGEM_PARCIAL = 9
/** Mensagem exata de apuração parcial (exigida pela homologação 07C.8C.2). */
const MSG_APURACAO_PARCIAL =
  'APURAÇÃO PARCIAL — DIAS FUTUROS E JORNADAS EM ANDAMENTO NÃO CONTABILIZADOS NO SALDO.'

/** Folha completa de um colaborador na competência (dados já interpretados pelo motor do espelho). */
interface FolhaPdf {
  funcionario: Funcionario
  dias: DiaEspelhoCalculado[]
  resumo: ResumoEspelhoMensal
}

export interface FolhaPdfColetivo {
  funcionario: Funcionario
  dias: DiaEspelhoCalculado[]
  resumo: ResumoEspelhoMensal | null
}

const MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

const SIGLA_DIA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

function dataBR(iso?: string | null): string {
  if (!iso) return '---'
  const p = iso.slice(0, 10).split('-')
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso
}

function horaBR(hhmmss?: string | null): string {
  if (!hhmmss) return ''
  const m = String(hhmmss).match(/(\d{1,2}):(\d{2})/)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : String(hhmmss).slice(0, 5)
}

/** Carrega a empresa do PocketBase (best-effort — PDF sai mesmo sem cadastro). */
async function carregarEmpresa(empresaInfo?: Empresa | null): Promise<Empresa | null> {
  if (empresaInfo) return empresaInfo
  try {
    const list = await pb.collection('empresa').getList<Empresa>(1, 1, { sort: '-created' })
    return list.items.length > 0 ? list.items[0] : null
  } catch {
    return null
  }
}

function nomeEmpresa(empresaInfo?: Empresa | null): string {
  return empresaInfo?.nome_fantasia?.trim() || empresaInfo?.razao_social?.trim() || EMPRESA_PADRAO
}

type UltimaTabela = { lastAutoTable?: { finalY: number } }

/** Posição final EFETIVA da última tabela impressa (base para posicionar o próximo bloco). */
function finalYUltimaTabela(doc: jsPDF, fallback: number): number {
  const y = (doc as unknown as UltimaTabela).lastAutoTable?.finalY
  return typeof y === 'number' ? y : fallback
}

/** Limite inferior útil do conteúdo na página atual. */
function limiteInferior(doc: jsPDF): number {
  return doc.internal.pageSize.getHeight() - MARGEM_INFERIOR
}

/**
 * Data de hoje no fuso America/Sao_Paulo (YYYY-MM-DD) — mesmo critério de
 * src/services/totaisRodapeEspelho.ts.
 */
function hojeISO_SP(): string {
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

/** Data atual no fuso America/Sao_Paulo, formato DD/MM/AAAA (referência da apuração parcial). */
function hojeBRReferencia(): string {
  const [a, m, d] = hojeISO_SP().split('-')
  return `${d}/${m}/${a}`
}

/** A competência (ano/mes) está em andamento (mês atual ou futuro)? Encerradas não recebem o aviso. */
function competenciaEmAndamento(ano: number, mes: number): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date())
    const [aAtual, mesAtual] = parts.split('-').map((v) => parseInt(v, 10))
    return ano > aAtual || (ano === aAtual && mes >= mesAtual)
  } catch {
    const d = new Date()
    return ano > d.getFullYear() || (ano === d.getFullYear() && mes >= d.getMonth() + 1)
  }
}

/** Mensagem de apuração parcial da competência, ou null quando a competência está encerrada. */
function mensagemApuracaoParcial(ano: number, mes: number): string | null {
  if (!competenciaEmAndamento(ano, mes)) return null
  return `${MSG_APURACAO_PARCIAL} Data de referência: ${hojeBRReferencia()}.`
}

/**
 * Garante espaço para um bloco de `alturaNecessaria` mm a partir de y.
 * Sem espaço: abre página nova e devolve TOP_CONTEUDO. Nunca desenha sobre cabeçalho/rodapé.
 */
function garantirEspaco(doc: jsPDF, y: number, alturaNecessaria: number): number {
  if (y + alturaNecessaria > limiteInferior(doc)) {
    doc.addPage()
    return TOP_CONTEUDO
  }
  return y
}

/** Título de seção em negrito (RESUMO DA APURAÇÃO, HISTÓRICO DE AJUSTES DE PONTO). */
function desenharTituloSecao(doc: jsPDF, titulo: string, y: number): number {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(15, 15, 15)
  doc.text(titulo, 14, y + 4)
  return y + 7
}

/**
 * Cabeçalho institucional MH MIXX + rodapé paginado, desenhados em TODAS as páginas.
 * Acentos dourado/roxo somente na faixa e no título — corpo em preto no branco.
 * `identificacaoPorPagina` devolve a linha de reidentificação do funcionário para
 * páginas de continuação (nome + matrícula + competência), dentro da margem superior
 * homologada (29 mm) — nunca provoca sobreposição com o conteúdo.
 */
function desenharCabecalhoRodape(
  doc: jsPDF,
  titulo: string,
  competencia: string,
  empresaNome: string,
  identificacaoPorPagina?: (pagina: number) => string | null,
) {
  const totalPaginas = doc.getNumberOfPages()
  for (let i = 1; i <= totalPaginas; i++) {
    doc.setPage(i)
    const width = doc.internal.pageSize.getWidth()
    const height = doc.internal.pageSize.getHeight()

    // Faixa superior dourada com acento roxo (assinatura MH MIXX)
    doc.setFillColor(DOURADO_RGB.r, DOURADO_RGB.g, DOURADO_RGB.b)
    doc.rect(0, 0, width, 3.2, 'F')
    doc.setFillColor(ROXO_RGB.r, ROXO_RGB.g, ROXO_RGB.b)
    doc.rect(0, 3.2, width * 0.3, 1.4, 'F')

    // Cabeçalho textual
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.setTextColor(15, 15, 15)
    doc.text(empresaNome, 14, 14)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(ROXO_RGB.r, ROXO_RGB.g, ROXO_RGB.b)
    doc.text(titulo, 14, 19.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(90, 90, 90)
    doc.text(
      `Competência: ${competencia}   •   Emitido em ${dataBR(new Date().toISOString())}`,
      14,
      24.5,
    )

    // HOTFIX 07C.8C.2 — páginas de continuação: reidentificação do funcionário
    // (nome completo + matrícula + competência). Espaço reservado dentro da margem
    // superior homologada (29 mm) — o conteúdo começa em TOP_CONTEUDO.
    const linhaIdent = identificacaoPorPagina?.(i)
    if (linhaIdent && i > 1) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.5)
      doc.setTextColor(15, 15, 15)
      doc.text(linhaIdent, 14, 27.3, { maxWidth: width - 28 })
    }

    // Rodapé com paginação
    doc.setDrawColor(DOURADO_RGB.r, DOURADO_RGB.g, DOURADO_RGB.b)
    doc.setLineWidth(0.4)
    doc.line(14, height - 8, width - 14, height - 8)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(110, 110, 110)
    doc.text('Sistema de RH MH MIXX — documento gerado automaticamente', 14, height - 4)
    doc.text(`Página ${i} de ${totalPaginas}`, width - 14, height - 4, { align: 'right' })
  }
}

/** Identificação do colaborador no topo da folha (cargo com coluna larga, sem cortar). */
function desenharIdentificacao(doc: jsPDF, folha: FolhaPdf): number {
  const f = folha.funcionario
  const jornada = f.expand?.jornada_atual
  const jornadaDesc = jornada
    ? `${jornada.nome} (${jornada.hora_entrada.slice(0, 5)} às ${jornada.hora_saida.slice(0, 5)})`
    : 'Padrão CLT 44h semanais'

  autoTable(doc, {
    startY: TOP_CONTEUDO,
    margin: { left: 14, right: 14, top: TOP_CONTEUDO, bottom: MARGEM_INFERIOR },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 1.8, lineWidth: 0.15, textColor: [15, 15, 15] },
    body: [
      [
        { content: `Colaborador: ${f.nome}`, colSpan: 2 },
        `Matrícula: ${f.matricula || '---'}`,
        `Situação: ${situacaoLabel(f.situacao)}`,
      ],
      [
        { content: `Cargo: ${f.expand?.cargo?.nome || 'Não definido'}`, colSpan: 2 },
        `Departamento: ${f.expand?.departamento?.nome || 'Não definido'}`,
        `Jornada: ${jornadaDesc}`,
      ],
    ],
    columnStyles: {
      0: { cellWidth: 48 },
      1: { cellWidth: 58 },
      2: { cellWidth: 38 },
      3: { cellWidth: 'auto' },
    },
    alternateRowStyles: { fillColor: [248, 246, 240] },
  })

  return finalYUltimaTabela(doc, TOP_CONTEUDO) + 4
}

function situacaoLabel(situacao: string): string {
  if (situacao === 'ativo') return 'Ativo'
  if (situacao === 'em_ferias') return 'Em Férias'
  if (situacao === 'afastado') return 'Afastado'
  return 'Desligado'
}

/** Sigla padronizada do dia da semana (Seg, Ter, …, Dom) — não quebra em duas linhas. */
function siglaDiaSemana(dataISO: string | null | undefined, label: string): string {
  const d = new Date(`${String(dataISO || '').slice(0, 10)}T12:00:00Z`)
  if (!Number.isNaN(d.getTime())) return SIGLA_DIA[d.getUTCDay()]
  return label
}

interface LinhaAjuste {
  data: string
  ajustado: string
  original: string
  responsavel: string
  justificativa: string
}

/** Coleta os ajustes (correção/anulação) interpretados pelo motor para a folha. */
function coletarAjustes(folha: FolhaPdf): LinhaAjuste[] {
  const linhas: LinhaAjuste[] = []
  for (const dia of folha.dias) {
    for (const m of dia.todasMarcacoes) {
      let original = ''
      let ajustado = ''
      let responsavel = ''
      let justificativa = ''

      if (m.corrigida && m.horarioOriginal) {
        original = horaBR(m.horarioOriginal)
        ajustado = m.horario
        responsavel = nomeResponsavel(m)
        justificativa = m.motivoCorrecao || 'Correção de horário de batida'
      } else if (m.anulado) {
        original = m.horario
        ajustado = 'ANULADA'
        responsavel = nomeResponsavel(m)
        justificativa = m.motivoAnulacao || 'Anulação de marcação indevida/duplicada'
      } else if (m.origem === 'tratamento_fechamento') {
        original = '— (inclusão)'
        ajustado = m.horario
        responsavel = nomeResponsavel(m)
        justificativa = m.tratamento?.justificativa || 'Inclusão de ponto faltante'
      }
      if (!ajustado) continue
      linhas.push({ data: dia.data, original, ajustado, responsavel, justificativa })
    }
  }
  return linhas
}

function nomeResponsavel(m: MarcacaoInterpreta): string {
  const u = m.tratamento?.expand?.usuario_responsavel
  const nome = (u as unknown as { name?: string; nome?: string; email?: string } | undefined)?.name
  return nome || 'RH / Admin'
}

/** Corpo dia a dia do espelho (tabela principal). */
function corpoDias(folha: FolhaPdf): string[][] {
  // HOTFIX 07C.8C.2 — classificação temporal de cada dia (mesmos critérios de
  // totaisRodapeEspelho.ts: relógio America/Sao_Paulo contra o fim previsto).
  const hoje = hojeISO_SP()
  const agora = agoraMinutosSP()
  return folha.dias.map((d) => {
    const estado = estadoDoDiaPdf(d, hoje, agora)

    const marcacoes = d.todasMarcacoes
      .map((m) => {
        const tags =
          m.anulado || m.corrigida || m.origem === 'tratamento_fechamento' || m.automatico
            ? tagMarcacao(m)
            : ''
        return (m.horario + (tags ? ' ' + tags : '')).trim()
      })
      .join(' | ')

    const itensOcorrencias: string[] = []
    if (d.intervaloAutomaticoAplicado) {
      itensOcorrencias.push(
        `Intervalo automático (${d.intervaloInfo?.inicio || ''} às ${d.intervaloInfo?.retorno || ''})`,
      )
    }
    for (const o of d.ocorrencias) {
      // Jornada não concluída: marcação incompleta / falta provisória não é irregularidade.
      if (
        (estado === 'em_andamento' || estado === 'pendente_conferencia') &&
        (o.tipo === 'marcacao_incompleta' || o.tipo === 'ausencia')
      ) {
        continue
      }
      itensOcorrencias.push(o.descricao)
    }

    let realizado = d.realizadoFormatado || '--'
    let diferenca = d.diferencaFormatada
    let ocorrencias = itensOcorrencias.join('; ')

    if (estado === 'futuro') {
      // Dia futuro de trabalho: só planejamento — sem falta, atraso nem débito.
      realizado = '—'
      diferenca = '—'
      ocorrencias = 'FUTURO'
    } else if (estado === 'em_andamento') {
      // Jornada em andamento: marcações preservadas; saldo definitivo aguarda o fim previsto.
      diferenca = '—'
      ocorrencias = ['EM ANDAMENTO', ...itensOcorrencias].join('; ')
    } else if (estado === 'pendente_conferencia') {
      // Horário previsto encerrado com marcações incompletas: não inventar marcações,
      // não apresentar débito integral definitivo — cabe à conferência do RH.
      diferenca = '—'
      ocorrencias = ['PENDENTE DE CONFERÊNCIA', ...itensOcorrencias].join('; ')
    }

    return [
      `${String(d.diaNumero).padStart(2, '0')}/${dataBR(d.data).slice(3)}`,
      siglaDiaSemana(d.data, d.diaSemanaLabel),
      d.previstoFormatado || '--',
      marcacoes || '--',
      realizado,
      diferenca,
      ocorrencias || 'Normal',
    ]
  })
}

/**
 * Classificação temporal do dia para o PDF (espelha os critérios de elegibilidade
 * de src/services/totaisRodapeEspelho.ts, que não exporta os auxiliares de estado).
 *   - apurado: dia passado, dia atual com jornada concluída, folga ou feriado
 *     (regras existentes preservadas; folga/feriado não geram débitos fictícios);
 *   - futuro: dia de trabalho futuro (só planejamento);
 *   - em_andamento: dia atual antes do fim previsto da jornada;
 *   - pendente_conferencia: dia atual com o horário previsto encerrado e a
 *     jornada ainda não formalmente encerrada pelas marcações.
 */
type EstadoDiaPdf = 'apurado' | 'futuro' | 'em_andamento' | 'pendente_conferencia'

/** Limite (em minutos do dia) do fim previsto da jornada: saída prevista, ou retorno do intervalo quando o intervalo foi batido e o retorno não. */
function limiteFimPrevistoMinutos(d: DiaEspelhoCalculado): number | null {
  const horario = d.jornadaPrevista
    ? getHorarioDiaJornada(d.jornadaPrevista, d.diaSemana as DiaSemanaSigla)
    : null
  if (!horario || !horario.ativo || !horario.hora_saida) return null
  const validas = (d.todasMarcacoes || []).filter((m) => !m.anulado && m.tipo !== 'avulsa')
  const bateuIntervalo = validas.some((m) => m.tipo === 'inicio_intervalo')
  const bateuRetorno = validas.some((m) => m.tipo === 'retorno_intervalo')
  return bateuIntervalo && !bateuRetorno && horario.hora_retorno_intervalo
    ? timeStringToMinutes(horario.hora_retorno_intervalo)
    : timeStringToMinutes(horario.hora_saida)
}

/** A jornada do dia está formalmente encerrada? (mesma leitura de totaisRodapeEspelho.ts) */
function jornadaDoDiaConcluidaPdf(d: DiaEspelhoCalculado, agoraMinutos: number): boolean {
  if (d.ehDiaFolga || d.ehFeriado) {
    return (d.realizadoMinutos || 0) > 0
  }
  const limite = limiteFimPrevistoMinutos(d)
  if (limite !== null && agoraMinutos < limite) return false

  const validas = (d.todasMarcacoes || []).filter((m) => !m.anulado && m.tipo !== 'avulsa')
  const temSaida = validas.some((m) => m.tipo === 'saida')
  if (!temSaida) return true
  const idxRetorno = validas.findIndex((m) => m.tipo === 'retorno_intervalo')
  if (idxRetorno >= 0) {
    return validas.some((m, i) => m.tipo === 'saida' && i > idxRetorno)
  }
  return validas.some((m, i) => m.tipo === 'saida' && i % 2 === 1)
}

function estadoDoDiaPdf(d: DiaEspelhoCalculado, hoje: string, agoraMinutos: number): EstadoDiaPdf {
  if (d.ehDiaFolga || d.ehFeriado) return 'apurado'
  if (d.data > hoje) return 'futuro'
  if (d.data < hoje) return 'apurado'
  if (jornadaDoDiaConcluidaPdf(d, agoraMinutos)) return 'apurado'
  const limite = limiteFimPrevistoMinutos(d)
  return limite !== null && agoraMinutos >= limite ? 'pendente_conferencia' : 'em_andamento'
}

function tagMarcacao(m: MarcacaoInterpreta): string {
  if (m.anulado) return '[ANULADA]'
  if (m.corrigida) return '[CORR]'
  if (m.origem === 'tratamento_fechamento') return '[AJ]'
  if (m.automatico) return '[AUTO]'
  return ''
}

function headDias(): string[] {
  return [
    'Data',
    'Dia',
    'Previsto',
    'Marcações (tags: [ANULADA] [CORR] [AJ] [AUTO])',
    'Realizado',
    'Diferença',
    'Ocorrências / Justificativas',
  ]
}

const COLUMN_STYLES_DIAS = {
  0: { cellWidth: 17 },
  1: { cellWidth: 11 },
  2: { cellWidth: 30 },
  3: { cellWidth: 42 },
  4: { cellWidth: 16, halign: 'right' as const },
  5: { cellWidth: 16, halign: 'right' as const },
  6: { cellWidth: 'auto' as const },
}

function desenharTabelaDias(doc: jsPDF, folha: FolhaPdf, startY: number): number {
  autoTable(doc, {
    startY,
    // Cabeçalho da tabela é repetido automaticamente nas páginas seguintes (margin.top reservado).
    margin: { left: 14, right: 14, top: TOP_CONTEUDO, bottom: MARGEM_INFERIOR },
    head: [headDias()],
    body: corpoDias(folha),
    theme: 'grid',
    styles: { fontSize: 6.8, cellPadding: 1.2, overflow: 'linebreak', lineWidth: 0.15 },
    headStyles: {
      fillColor: DOURADO_TUPLE,
      textColor: [25, 22, 5],
      fontStyle: 'bold',
      fontSize: 6.8,
    },
    alternateRowStyles: { fillColor: [250, 249, 245] },
    columnStyles: COLUMN_STYLES_DIAS,
    didParseCell: (data) => {
      if (data.section !== 'body') return
      const raw = String(data.cell.raw || '')
      // HOTFIX 07C.8C.2 — rótulos de estado temporal destacados em itálico cinza.
      if (data.column.index === 6 && /FUTURO|EM ANDAMENTO|PENDENTE DE CONFERÊNCIA/.test(raw)) {
        data.cell.styles.textColor = [110, 110, 110]
        data.cell.styles.fontStyle = 'italic'
      } else if (raw.includes('[ANULADA]')) {
        data.cell.styles.textColor = [110, 110, 110]
        data.cell.styles.fontStyle = 'italic'
      } else if (raw.includes('[CORR]') || raw.includes('[AJ]')) {
        data.cell.styles.fontStyle = 'bold'
      }
    },
  })
  return finalYUltimaTabela(doc, startY) + 4
}

/** Bloco RESUMO DA APURAÇÃO (totalizadores da competência) — sempre desenhado como um todo. */
function desenharTotais(doc: jsPDF, folha: FolhaPdf, startY: number): number {
  const r = folha.resumo
  // Totais recalculados a partir dos PRÓPRIOS dias renderizados na folha:
  // garante Diferença Bruta = Total Realizado − Total Previsto (soma das diferenças diárias),
  // em vez de depender dos agregados do resumo.
  const t = resumirTotaisRodape(folha.dias, r)
  const diferencaBruta = t.saldoLiquidoMinutos
  // Saldo negativo não gera crédito: o campo só aparece com saldo positivo
  const creditoMes = t.creditoMesMinutos

  autoTable(doc, {
    startY,
    margin: { left: 14, right: 14, top: TOP_CONTEUDO, bottom: MARGEM_INFERIOR },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 1.8, lineWidth: 0.15, textColor: [15, 15, 15] },
    body: [
      [
        `Dias trabalhados: ${r.totalDiasTrabalhados}`,
        `Dias de folga: ${r.totalDiasFolga}`,
        `Atrasos: ${r.totalAtrasos}`,
        `Ocorrências: ${r.totalOcorrencias}`,
      ],
      [
        `Total previsto: ${minutesToSignedString(t.previstoMinutos)}`,
        `Total realizado: ${minutesToSignedString(t.realizadoMinutos)}`,
        `Diferença bruta: ${minutesToSignedString(diferencaBruta)}`,
        creditoMes > 0
          ? `Crédito do Mês: +${minutesToTimeString(creditoMes)}`
          : 'Crédito do Mês: —',
      ],
    ],
    columnStyles: {
      0: { cellWidth: 44 },
      1: { cellWidth: 36 },
      2: { cellWidth: 44 },
      3: { cellWidth: 'auto' },
    },
    alternateRowStyles: { fillColor: [248, 246, 240] },
  })

  return finalYUltimaTabela(doc, startY) + 4
}

/** Desenha a tabela de ajustes (marcação original → ajustada, responsável, justificativa). */
function desenharAjustes(doc: jsPDF, folha: FolhaPdf, startY: number): number {
  const linhas = coletarAjustes(folha)
  if (linhas.length === 0) return startY

  autoTable(doc, {
    startY,
    margin: { left: 14, right: 14, top: TOP_CONTEUDO, bottom: MARGEM_INFERIOR },
    head: [['Data', 'Marcação original', 'Ajustada', 'Responsável', 'Justificativa']],
    body: linhas.map((a) => [
      dataBR(a.data),
      a.original,
      a.ajustado,
      a.responsavel,
      a.justificativa,
    ]),
    theme: 'grid',
    styles: { fontSize: 6.8, cellPadding: 1.2, overflow: 'linebreak', lineWidth: 0.15 },
    headStyles: {
      fillColor: [109, 40, 217],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.8,
    },
    alternateRowStyles: { fillColor: [250, 249, 245] },
    columnStyles: {
      0: { cellWidth: 20 },
      1: { cellWidth: 30 },
      2: { cellWidth: 30 },
      3: { cellWidth: 35 },
      4: { cellWidth: 'auto' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && String(data.cell.raw || '') === 'ANULADA') {
        data.cell.styles.fontStyle = 'italic'
        data.cell.styles.textColor = [110, 110, 110]
      }
    },
  })
  return finalYUltimaTabela(doc, startY) + 4
}

/** Bloco de legenda [AJ] [CORR] [ANUL] [AUTO] + linhas de assinatura. */
function desenharRodapeFolha(doc: jsPDF, startY: number): number {
  const width = doc.internal.pageSize.getWidth()

  let y = startY + 4
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(80, 80, 80)
  doc.text(
    'Legenda: [AJ] ajuste/inclusão do RH  •  [CORR] correção de horário  •  [ANUL] marcação anulada (original preservado)  •  [AUTO] intervalo automático',
    14,
    y,
    { maxWidth: width - 28 },
  )
  y += 14

  // Linhas de assinatura (funcionário + responsável) com data
  const metade = (width - 28) / 2
  const desenharLinha = (rotulo: string, x: number) => {
    doc.setDrawColor(60, 60, 60)
    doc.setLineWidth(0.3)
    doc.line(x, y, x + metade - 8, y)
    doc.setFontSize(7.5)
    doc.setTextColor(50, 50, 50)
    doc.text(rotulo, x, y + 4)
    doc.text('Data: ____/____/______', x, y + 8)
  }
  desenharLinha('Assinatura do(a) Colaborador(a)', 14)
  desenharLinha('Assinatura do(a) Responsável (RH/Gestão)', 14 + metade + 8)
  return y + 14
}

/** Linha de reidentificação das páginas de continuação (nome completo + matrícula + competência). */
function linhaIdentificacaoFuncionario(f: Funcionario, competencia: string): string {
  return `Colaborador: ${f.nome}   •   Matrícula: ${f.matricula || '---'}   •   Competência: ${competencia}`
}

/**
 * Renderiza UMA folha completa com a paginação rígida do documento:
 * PÁGINA 1: cabeçalho (carimbado no fim) + identificação + tabela de marcações diárias.
 * PÁGINA(S) SEGUINTE(S), QUANDO NECESSÁRIA(S): identificação + RESUMO DA APURAÇÃO agrupado +
 * HISTÓRICO DE AJUSTES DE PONTO + legenda + assinaturas.
 * Quantas páginas forem necessárias — sem limite artificial.
 */
function desenharFolhaEm(
  doc: jsPDF,
  folha: FolhaPdf,
  competencia: string,
  mensagemParcial: string | null,
) {
  const identY = desenharIdentificacao(doc, folha)
  let y = desenharTabelaDias(doc, folha, identY)

  // Bloco de resumo é atômico (inclui a mensagem de apuração parcial, quando houver):
  // se não couber inteiro abaixo da tabela, vai para página nova levando a
  // identificação do funcionário (competência já consta no cabeçalho de toda página).
  const alturaResumo = ALTURA_BLOCO_RESUMO + (mensagemParcial ? ALTURA_MENSAGEM_PARCIAL : 0)
  if (y + alturaResumo > limiteInferior(doc)) {
    doc.addPage()
    y = desenharIdentificacao(doc, folha)
  }
  y = garantirEspaco(doc, y, alturaResumo)
  y = desenharTituloSecao(doc, 'RESUMO DA APURAÇÃO', y)
  y = desenharTotais(doc, folha, y)

  // HOTFIX 07C.8C.2 — aviso de apuração parcial (somente competência em andamento)
  if (mensagemParcial) {
    const width = doc.internal.pageSize.getWidth()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(130, 30, 30)
    doc.text(mensagemParcial, 14, y + 2, { maxWidth: width - 28 })
    y += ALTURA_MENSAGEM_PARCIAL
  }

  // Histórico de ajustes com título próprio (só quando existirem ajustes)
  if (coletarAjustes(folha).length > 0) {
    y = garantirEspaco(doc, y, 26) // título + cabeçalho + primeira linha da tabela
    y = desenharTituloSecao(doc, 'HISTÓRICO DE AJUSTES DE PONTO', y)
    y = desenharAjustes(doc, folha, y)
  }

  // Legenda + assinaturas: reserva o espaço do bloco inteiro (nunca corta assinatura)
  y = garantirEspaco(doc, y, ALTURA_BLOCO_ASSINATURA)
  desenharRodapeFolha(doc, y)
  void competencia
}

/**
 * PDF individual do Espelho de Ponto do colaborador na competência (A4 retrato).
 */
export async function gerarPdfEspelhoFuncionario(params: {
  funcionario: Funcionario
  dias: DiaEspelhoCalculado[]
  resumo: ResumoEspelhoMensal | null
  empresaInfo?: Empresa | null
  ano: number
  mes: number
}): Promise<jsPDF> {
  const { funcionario, dias, resumo, ano, mes } = params
  const empresa = await carregarEmpresa(params.empresaInfo)
  const empresaNome = nomeEmpresa(empresa)

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const competencia = `${MESES[mes - 1]}/${ano}`
  const titulo = 'ESPELHO DE PONTO MENSAL'
  const folha: FolhaPdf = {
    funcionario,
    dias,
    resumo:
      resumo ||
      ({
        totalDiasNoMes: 0,
        totalDiasTrabalhados: 0,
        totalDiasFolga: 0,
        previstoTotalMinutos: 0,
        realizadoTotalMinutos: 0,
        saldoTotalMinutos: 0,
        horasExtrasMinutos: 0,
        horasFaltasMinutos: 0,
        totalBancoCreditoMinutos: 0,
        totalBancoDebitoMinutos: 0,
        totalOcorrencias: 0,
        totalMarcacoesIncompletas: 0,
        totalAtestados: 0,
        totalAtrasos: 0,
      } as ResumoEspelhoMensal),
  }

  // HOTFIX 07C.8C.2 — apuração parcial (só quando a competência está em andamento)
  const parcial = mensagemApuracaoParcial(ano, mes)

  desenharFolhaEm(doc, folha, competencia, parcial)

  // HOTFIX 07C.8C.2 — reidentificação nas páginas de continuação (nome completo +
  // matrícula + competência). A folha individual começa na página 1.
  const linhaIdent = linhaIdentificacaoFuncionario(funcionario, competencia)
  const identPorPagina: Record<number, string> = {}
  for (let p = 2; p <= doc.getNumberOfPages(); p++) identPorPagina[p] = linhaIdent

  desenharCabecalhoRodape(doc, titulo, competencia, empresaNome, (p) => identPorPagina[p] || null)

  doc.save(
    `espelho_ponto_${funcionario.matricula || funcionario.id}_${ano}-${String(mes).padStart(2, '0')}.pdf`,
  )
  return doc
}

/**
 * PDF coletivo: uma folha por colaborador com vínculo na competência; 1 funcionário por página
 * (addPage entre eles), continuidade em múltiplas páginas quando a tabela não couber.
 * Reutiliza exatamente o mesmo gerador da folha individual (desenharFolhaEm).
 */
export async function gerarPdfEspelhoColetivo(params: {
  folhas: FolhaPdfColetivo[]
  empresaInfo?: Empresa | null
  ano: number
  mes: number
}): Promise<jsPDF> {
  const { folhas, ano, mes } = params
  if (!folhas.length) throw new Error('Nenhuma folha informada para o PDF coletivo.')

  const empresa = await carregarEmpresa(params.empresaInfo)
  const empresaNome = nomeEmpresa(empresa)

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const competencia = `${MESES[mes - 1]}/${ano}`
  const titulo = 'ESPELHO DE PONTO MENSAL — FOLHAS DO MÊS (COLETIVO)'
  const parcial = mensagemApuracaoParcial(ano, mes)

  // HOTFIX 07C.8C.2 — páginas de continuação de cada folha ganham a reidentificação
  // do respectivo colaborador (a primeira página de cada folha já tem a tabela de identificação).
  const identPorPagina: Record<number, string> = {}
  folhas.forEach((folha, idx) => {
    if (idx > 0) doc.addPage()
    const primeiraPaginaFolha = doc.getNumberOfPages()
    desenharFolhaEm(doc, folha, competencia, parcial)
    const linha = linhaIdentificacaoFuncionario(folha.funcionario, competencia)
    for (let p = primeiraPaginaFolha + 1; p <= doc.getNumberOfPages(); p++) {
      identPorPagina[p] = linha
    }
  })

  desenharCabecalhoRodape(doc, titulo, competencia, empresaNome, (p) => identPorPagina[p] || null)
  return doc
}
