/**
 * Geração de PDFs do Relatório de Horas Extras — MH MIXX.
 *
 * Usa jsPDF + jspdf-autotable (resolvidos como dependências a partir dos
 * imports pelo pipeline da Skip).
 *
 * Padrão institucional MH MIXX: dourado #D4AF37 e roxo do açaí #7C3AED no
 * cabeçalho; as tabelas saem em preto no branco para impressão legível e
 * sem truncamento (A4 paisagem, larguras de coluna fixas).
 */
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { formatBRCurrency, formatBRDate } from '@/lib/formatters'
import type {
  RelatorioHorasExtras,
  FuncionarioHorasExtras,
  ItemLancamentoHoraExtra,
} from './horasExtrasRelatorioService'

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

const DOURADO_RGB = { r: 212, g: 175, b: 55 } // #D4AF37
const ROXO_RGB = { r: 124, g: 58, b: 237 } // #7C3AED
// jspdf-autotable espera tuplas [r,g,b] no estilo Color — objetos com chaves r/g/b falham no typecheck
const DOURADO_TUPLE = [DOURADO_RGB.r, DOURADO_RGB.g, DOURADO_RGB.b] as [number, number, number]
const ROXO_TUPLE = [ROXO_RGB.r, ROXO_RGB.g, ROXO_RGB.b] as [number, number, number]

const EMPRESA_PADRAO = 'MH MIXX AÇAÍ E FRUTAS CONGELADAS'

function dataBR(iso?: string): string {
  if (!iso) return '---'
  const p = iso.slice(0, 10).split('-')
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso
}

function formatarMinutos(min: number): string {
  const sinal = min < 0 ? '-' : '+'
  const abs = Math.abs(Math.round(min))
  return `${sinal}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}

/** Cabeçalho institucional MH MIXX + rodapé paginado, desenhados em TODAS as páginas. */
function desenharCabecalhoRodape(doc: jsPDF, titulo: string, competencia: string) {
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
    doc.text(EMPRESA_PADRAO, 14, 14)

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

function situacaoLabel(situacao: string): string {
  if (situacao === 'ativo') return 'Ativo'
  if (situacao === 'em_ferias') return 'Em Férias'
  if (situacao === 'afastado') return 'Afastado'
  return 'Desligado'
}

/**
 * Exporta o relatório consolidado de horas extras (quadro por funcionário) em PDF A4 paisagem.
 * Valores salariais aparecem apenas quando isAdmin (já vêm preenchidos no relatório).
 */
export function gerarPdfRelatorioHorasExtras(
  relatorio: RelatorioHorasExtras,
  funcionarios: FuncionarioHorasExtras[],
): jsPDF {
  const isAdmin = !!relatorio.isAdmin
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const titulo = 'RELATÓRIO DE HORAS EXTRAS — CONSOLIDADO'
  const competencia = `${MESES[relatorio.mes - 1]}/${relatorio.ano}`

  // Resumo geral
  autoTable(doc, {
    startY: 29,
    margin: { left: 14, right: 14, top: 29, bottom: 16 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 1.8, lineWidth: 0.15 },
    body: [
      [
        `HE apuradas no período: ${relatorio.totalHorasExtrasFormatado}`,
        `Créditos vencidos a pagar HE +50%: ${relatorio.totalCreditoVencidoFormatado}`,
        `Colaboradores com HE: ${relatorio.totalFuncionariosComHE} de ${relatorio.totalFuncionariosAtivos} ativos`,
        isAdmin && relatorio.valorTotalEstimadoPagar !== undefined
          ? `Total estimado a pagar: ${formatBRCurrency(relatorio.valorTotalEstimadoPagar)}`
          : 'Valores salariais restritos ao administrador',
      ],
    ],
    columnStyles: {
      0: { cellWidth: 62 },
      1: { cellWidth: 64 },
      2: { cellWidth: 64 },
      3: { cellWidth: 'auto' },
    },
    alternateRowStyles: { fillColor: [248, 246, 240] },
  })

  // Quadro consolidado por funcionário
  const head = isAdmin
    ? [
        [
          'Matrícula',
          'Colaborador',
          'Departamento',
          'Cargo',
          'Jornada',
          'Situação',
          'HE do Período',
          'Vencido a Pagar +50%',
          'Salário (R$)',
          'Valor-Hora (R$)',
          'Valor Estimado (R$)',
        ],
      ]
    : [
        [
          'Matrícula',
          'Colaborador',
          'Departamento',
          'Cargo',
          'Jornada',
          'Situação',
          'HE do Período',
          'Vencido a Pagar +50%',
        ],
      ]

  const body = funcionarios.map((f) => {
    const linha: string[] = [
      f.matricula,
      f.nome,
      f.departamentoNome,
      f.cargoNome,
      f.jornadaNome,
      situacaoLabel(f.situacao),
      f.horasExtrasPeriodoFormatado,
      f.creditoVencidoFormatado,
    ]
    if (isAdmin) {
      linha.push(
        f.salarioContratual !== undefined && f.salarioContratual > 0
          ? formatBRCurrency(f.salarioContratual)
          : '---',
        f.valorHora !== undefined ? formatBRCurrency(f.valorHora) : '---',
        f.valorEstimadoPagar !== undefined && f.valorEstimadoPagar > 0
          ? formatBRCurrency(f.valorEstimadoPagar)
          : '---',
      )
    }
    return linha
  })

  autoTable(doc, {
    startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5,
    margin: { left: 14, right: 14, top: 29, bottom: 16 },
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 7.2, cellPadding: 1.4, overflow: 'linebreak', lineWidth: 0.15 },
    headStyles: {
      fillColor: DOURADO_TUPLE,
      textColor: [25, 22, 5],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    alternateRowStyles: { fillColor: [250, 249, 245] },
    columnStyles: {
      0: { cellWidth: 17 },
      1: { cellWidth: 50 },
      2: { cellWidth: 33 },
      3: { cellWidth: 31 },
      4: { cellWidth: 29 },
      5: { cellWidth: 19 },
      6: { cellWidth: 21, halign: 'right' },
      7: { cellWidth: 25, halign: 'right' },
      ...(isAdmin
        ? {
            8: { cellWidth: 25, halign: 'right' },
            9: { cellWidth: 23, halign: 'right' },
            10: { cellWidth: 27, halign: 'right' },
          }
        : {}),
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return
      const col = data.column.index
      if (isAdmin && col >= 8) {
        data.cell.styles.fontStyle = 'bold'
      }
      if (col === 7 && String(data.cell.raw || '') !== '00:00') {
        data.cell.styles.fontStyle = 'bold'
      }
    },
  })

  desenharCabecalhoRodape(doc, titulo, competencia)
  return doc
}

/**
 * Exporta o extrato individual de horas extras de um colaborador em PDF A4 paisagem:
 * data (DD/MM/AAAA), minutos, origem, saldo acumulado e lançamentos vencidos com
 * selo "Vencido — a pagar HE +50%".
 */
export function gerarPdfExtratoIndividual(
  funcionario: FuncionarioHorasExtras,
  ano: number,
  mes: number,
  isAdmin: boolean,
): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const titulo = 'EXTRATO INDIVIDUAL DE HORAS EXTRAS'
  const competencia = `${MESES[mes - 1]}/${ano}`

  autoTable(doc, {
    startY: 29,
    margin: { left: 14, right: 14, top: 29, bottom: 16 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 1.8, lineWidth: 0.15 },
    body: [
      [
        `Colaborador: ${funcionario.nome}`,
        `Matrícula: ${funcionario.matricula}`,
        `Departamento: ${funcionario.departamentoNome}`,
        `Cargo: ${funcionario.cargoNome}`,
      ],
      [
        `HE do período: ${funcionario.horasExtrasPeriodoFormatado}`,
        `Crédito vencido (>6 meses): ${funcionario.creditoVencidoFormatado}`,
        `Jornada: ${funcionario.jornadaNome}`,
        isAdmin && funcionario.valorEstimadoPagar !== undefined
          ? `Valor estimado a pagar (+50%): ${formatBRCurrency(funcionario.valorEstimadoPagar)}`
          : 'Valores salariais restritos ao administrador',
      ],
    ],
    columnStyles: {
      0: { cellWidth: 76 },
      1: { cellWidth: 62 },
      2: { cellWidth: 76 },
      3: { cellWidth: 'auto' },
    },
    alternateRowStyles: { fillColor: [248, 246, 240] },
  })

  const head: string[] = isAdmin
    ? [
        'Data (DD/MM/AAAA)',
        'Origem',
        'Descrição',
        'Minutos',
        'Horas',
        'Saldo Acumulado',
        'Status',
        'Data-Limite Compensação',
        'Valor Sugerido (R$)',
      ]
    : [
        'Data (DD/MM/AAAA)',
        'Origem',
        'Descrição',
        'Minutos',
        'Horas',
        'Saldo Acumulado',
        'Status',
        'Data-Limite Compensação',
      ]

  let saldoAcumulado = 0
  const body = funcionario.extrato.map((item: ItemLancamentoHoraExtra) => {
    saldoAcumulado += item.minutos
    const status = item.vencido ? 'Vencido — a pagar HE +50%' : 'Apurado no período'
    const linha: string[] = [
      dataBR(item.data),
      item.origemLabel,
      item.descricao,
      String(item.minutos),
      item.horasFormatadas,
      formatarMinutos(saldoAcumulado),
      status,
      item.dataLimiteCompensacao ? dataBR(item.dataLimiteCompensacao) : '---',
    ]
    if (isAdmin) {
      linha.push(item.valorEstimado !== undefined ? formatBRCurrency(item.valorEstimado) : '---')
    }
    return linha
  })

  autoTable(doc, {
    startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5,
    margin: { left: 14, right: 14, top: 29, bottom: 16 },
    head: [head],
    body,
    theme: 'grid',
    styles: { fontSize: 7.2, cellPadding: 1.4, overflow: 'linebreak', lineWidth: 0.15 },
    headStyles: {
      fillColor: ROXO_TUPLE,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    alternateRowStyles: { fillColor: [250, 249, 245] },
    columnStyles: {
      0: { cellWidth: 23 },
      1: { cellWidth: 38 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 15, halign: 'right' },
      4: { cellWidth: 17, halign: 'right' },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 38 },
      7: { cellWidth: 24 },
      ...(isAdmin ? { 8: { cellWidth: 27, halign: 'right' } } : {}),
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 6) {
        if (String(data.cell.raw || '').startsWith('Vencido')) {
          data.cell.styles.fontStyle = 'bold'
        }
      }
      if (data.section === 'body' && data.column.index === 5) {
        data.cell.styles.fontStyle = 'bold'
      }
    },
  })

  desenharCabecalhoRodape(doc, titulo, competencia)
  return doc
}

/** Baixa o PDF com o nome de arquivo informado. */
export function baixarPdf(doc: jsPDF, nomeArquivo: string) {
  doc.save(nomeArquivo)
}
