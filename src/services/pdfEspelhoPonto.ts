/**
 * PDF do Espelho de Ponto (individual e coletivo)
 * Padrão de src/services/pdfHorasExtras.ts: jsPDF + jspdf-autotable, A4, identidade MH MIXX (preto/dourado/roxo).
 */
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { Funcionario, Empresa } from '@/types/rh'
import type { DiaEspelhoCalculado, ResumoEspelhoMensal } from '@/lib/calculoHoras'
import { minutesToHoursText } from '@/lib/calculoHoras'
import { formatBRDate } from '@/lib/formatters'
import pb from '@/lib/pocketbase/client'

const DOURADO: [number, number, number] = [212, 175, 55]
const ROXO: [number, number, number] = [109, 40, 217]
const PRETO: [number, number, number] = [15, 23, 42]
const CINZA: [number, number, number] = [100, 116, 139]
const LINHA: [number, number, number] = [226, 232, 240]
const ZEBRA: [number, number, number] = [248, 250, 252]

const SIGLA_DIA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

interface FolhaPdf {
  funcionario: Funcionario
  dias: DiaEspelhoCalculado[]
  resumo: ResumoEspelhoMensal
}

interface EspelhoPdfInput {
  folhas: FolhaPdf[]
  empresaInfo?: Empresa | null
  ano: number
  mes: 1 | 2 | 3 | 4 | 5 | 6 | helo | 7 | 8 | 9 | 10 | 11 | 12
}
