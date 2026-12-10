import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { formatBRDate } from '@/lib/formatters'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  Search,
  ShieldAlert,
  User,
  Users,
} from 'lucide-react'
import {
  carregarConferencia,
  TOLERANCIA_DIVERGENCIA_MIN,
  TIPO_LABEL,
  type InconsistenciaItem,
  type OpAjuste,
  type TipoMarcacao,
} from '@/services/conferenciaPontoService'
import { fechamentoFolhaService } from '@/services/rh'

/** Nomes dos meses (pt-BR) para a seleção de competência. */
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

const LABEL_OP: Record<OpAjuste, string> = {
  manter: 'Conferida',
  incluir: 'Incluir batida',
  anular: 'Anular batida',
  corrigir: 'Corrigir horário',
}

const TIPO_BATIDA_LABEL: Record<TipoMarcacao, string> = {
  entrada: 'Entrada',
  inicio_intervalo: 'Início do intervalo',
  retorno_intervalo: 'Retorno do intervalo',
  saida: 'Saída',
  outro: 'Avulsa',
}

/** Badge visual pelo tipo de inconsistência (identidade MH MIXX: dourado/roxo). */
function TipoBadge({ tipo }: { tipo: InconsistenciaItem['tipo'] }) {
  const cls =
    tipo === 'batidas_faltantes'
      ? 'bg-red-500/15 text-red-300 border-red-500/40'
      : tipo === 'registro_incompleto'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
        : tipo === 'ordem_invalida'
          ? 'bg-purple-500/15 text-purple-300 border-purple-500/40'
          : 'bg-sky-500/15 text-sky-300 border-sky-500/40'
  return (
    <Badge variant="outline" className={`${cls} whitespace-nowrap`}>
      {TIPO_LABEL[tipo]}
    </Badge>
  )
}

/** Indicador compacto (visão geral ou individual). */
function Indicador({
  titulo,
  valor,
  icone,
  destaque,
}: {
  titulo: string
  valor: number
  icone: React.ReactNode
  destaque?: string
}) {
  return (
    <div
      className={`rounded-md border px-3 py-2 min-w-[120px] ${
        destaque || 'border-[#D4AF37]/20 bg-[#070B11]'
      }`}
    >
      <div className="flex items-center gap-1.5 text-[11px] text-amber-100/60 whitespace-nowrap">
        {icone}
        {titulo}
      </div>
      <div className="text-xl font-bold text-amber-50 leading-tight">{valor}</div>
    </div>
  )
}

interface ItemEditavel {
  // Horários corrigidos (editáveis, HH:MM), um por operação de gravação
  // (ex.: batidas faltantes = entrada e saída), alinhado a operacoesSugeridas
  horarios: string[]
  justificativa: string
  incluir: boolean // checkbox do lote
}

interface PropsPrevia {
  open: boolean
  onOpenChange: (open: boolean) => void
  titulo: string
  registros: RegistroPrevio[]
  onConfirm: () => void
  processando: boolean
}

/** Uma operação exata a gravar (listada na prévia e passada ao ajustarPonto). */
export interface RegistroPrevio {
  funcionario: string
  funcionarioId: string
  data: string
  op: OpAjuste
  registroId?: string
  hora: string
  tipo: TipoMarcacao
  justificativa: string
}

function DialogPrevia({
  open,
  onOpenChange,
  titulo,
  registros,
  onConfirm,
  processando,
}: PropsPrevia) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-[#0F1520] border-[#D4AF37]/30 text-amber-50">
        <DialogHeader>
          <DialogTitle className="text-[#D4AF37] flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" />
            {titulo}
          </DialogTitle>
          <DialogDescription className="text-amber-100/70">
            Revise exatamente o que será gravado. Nada é alterado automaticamente — cada operação
            gera um tratamento de ponto auditado e o registro original é preservado.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-y-auto rounded-md border border-[#D4AF37]/20">
          <Table>
            <TableHeader>
              <TableRow className="border-[#D4AF37]/20">
                <TableHead className="text-amber-100/80">Operação</TableHead>
                <TableHead className="text-amber-100/80">Funcionário</TableHead>
                <TableHead className="text-amber-100/80">Data</TableHead>
                <TableHead className="text-amber-100/80">Tipo</TableHead>
                <TableHead className="text-amber-100/80">Horário</TableHead>
                <TableHead className="text-amber-100/80">Justificativa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {registros.map((r, i) => (
                <TableRow key={i} className="border-[#D4AF37]/10">
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={
                        r.op === 'incluir'
                          ? 'bg-purple-500/15 text-purple-300 border-purple-500/40 whitespace-nowrap'
                          : r.op === 'anular'
                            ? 'bg-red-500/15 text-red-300 border-red-500/40 whitespace-nowrap'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40 whitespace-nowrap'
                      }
                    >
                      {LABEL_OP[r.op]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-amber-50">{r.funcionario}</TableCell>
                  <TableCell className="text-amber-50 whitespace-nowrap">
                    {formatBRDate(r.data)}
                  </TableCell>
                  <TableCell className="text-amber-50">{TIPO_BATIDA_LABEL[r.tipo]}</TableCell>
                  <TableCell className="text-amber-50 font-mono">{r.hora}</TableCell>
                  <TableCell className="text-amber-100/80 break-words min-w-[160px]">
                    {r.justificativa}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={processando}>
            Cancelar
          </Button>
          <Button
            onClick={onConfirm}
            disabled={processando || registros.length === 0}
            className="bg-[#D4AF37] text-black hover:bg-[#D4AF37]/85"
          >
            {processando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {processando ? 'Gravando…' : 'Confirmar gravação'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ConferenciaPonto() {
  const { user } = useAuth()
  const { toast } = useToast()
  const isAdmin = user?.role === 'admin'

  // Competência padrão: novembro/2026 (conferência da folha em curso)
  const [ano, setAno] = useState(2026)
  const [mes, setMes] = useState(11)

  const [loading, setLoading] = useState(true)
  const [processando, setProcessando] = useState(false)
  const [itens, setItens] = useState<InconsistenciaItem[]>([])
  const [fechamento, setFechamento] = useState<import('@/types/rh').FechamentoFolha | null>(null)
  const [funcionarios, setFuncionarios] = useState<import('@/types/rh').Funcionario[]>([])

  // Funcionário selecionado individualmente ('' = visão geral da competência)
  const [funcionarioSelecionado, setFuncionarioSelecionado] = useState('')
  const [buscaFuncionario, setBuscaFuncionario] = useState('')
  const [listaAberta, setListaAberta] = useState(false)
  const containerFuncRef = useRef<HTMLDivElement>(null)

  // Estado editável por item (horário corrigido, justificativa, incluir no lote)
  const [edicoes, setEdicoes] = useState<Record<string, ItemEditavel>>({})

  // Itens conferidos nesta sessão (sobrevive à recarga da competência até trocá-la)
  const [conferidasSessao, setConferidasSessao] = useState<Set<string>>(new Set())

  // Filtros de visualização
  const [busca, setBusca] = useState('')
  const [filtroTipo, setFiltroTipo] = useState<'todos' | InconsistenciaItem['tipo']>('todos')

  // Painel de detalhes expandido (descrição, sugestão e justificativa fora da tabela)
  const [detalheAberto, setDetalheAberto] = useState<string | null>(null)

  // Prévia de gravação (individual ou lote)
  const [previa, setPrevia] = useState<{
    open: boolean
    titulo: string
    registros: PropsPrevia['registros']
    acao: () => Promise<void>
  }>({ open: false, titulo: '', registros: [], acao: async () => {} })

  const competenciaFechada = fechamento?.status === 'fechado'

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const res = await carregarConferencia(ano, mes)
      setItens(res.itens)
      setFechamento(res.fechamento)
      setFuncionarios(res.funcionarios)
      const ed: Record<string, ItemEditavel> = {}
      for (const it of res.itens) {
        ed[it.id] = {
          horarios: it.operacoesSugeridas.filter((o) => o.op !== 'manter').map((o) => o.hora),
          justificativa: '',
          incluir: false,
        }
      }
      setEdicoes(ed)
    } catch (err: any) {
      toast({
        title: 'Erro ao carregar conferência',
        description: err?.message || 'Não foi possível carregar os dados da competência.',
        variant: 'destructive',
      })
      setItens([])
      setFechamento(null)
      setFuncionarios([])
    } finally {
      setLoading(false)
    }
  }, [ano, mes, toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  // Fecha a lista pesquisável ao clicar fora dela
  useEffect(() => {
    if (!listaAberta) return
    const fora = (e: MouseEvent) => {
      if (containerFuncRef.current && !containerFuncRef.current.contains(e.target as Node)) {
        setListaAberta(false)
      }
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [listaAberta])

  /** Funcionários com vínculo na competência, ordenados por nome (inclui sem inconsistências). */
  const funcionariosOrdenados = useMemo(
    () => [...funcionarios].sort((a, b) => a.nome.localeCompare(b.nome)),
    [funcionarios],
  )

  /** Inconsistências pendentes (ainda sem tratamento) por funcionário. */
  const pendentesPorFuncionario = useMemo(() => {
    const mapa = new Map<string, number>()
    for (const it of itens) {
      mapa.set(it.funcionarioId, (mapa.get(it.funcionarioId) || 0) + 1)
    }
    return mapa
  }, [itens])

  /** Lista pesquisável por nome ou matrícula, com contagem de pendências. */
  const funcionariosFiltrados = useMemo(() => {
    const t = buscaFuncionario.trim().toLowerCase()
    if (!t) return funcionariosOrdenados
    return funcionariosOrdenados.filter(
      (f) => f.nome.toLowerCase().includes(t) || f.matricula.toLowerCase().includes(t),
    )
  }, [funcionariosOrdenados, buscaFuncionario])

  const funcionarioAtual = useMemo(
    () => funcionarios.find((f) => f.id === funcionarioSelecionado) || null,
    [funcionarios, funcionarioSelecionado],
  )

  /** Troca de funcionário/competência limpa as seleções de lote e o painel de detalhes. */
  const limparSelecoes = useCallback(() => {
    setEdicoes((prev) => {
      const next: Record<string, ItemEditavel> = {}
      for (const [id, ed] of Object.entries(prev)) {
        next[id] = { ...ed, incluir: false }
      }
      return next
    })
    setDetalheAberto(null)
  }, [])

  const selecionarFuncionario = (id: string) => {
    setFuncionarioSelecionado(id)
    setBuscaFuncionario('')
    setListaAberta(false)
    limparSelecoes()
    setBusca('')
  }

  const voltarVisaoGeral = () => {
    setFuncionarioSelecionado('')
    setBuscaFuncionario('')
    limparSelecoes()
    setDetalheAberto(null)
  }

  const itensFiltrados = useMemo(() => {
    return itens.filter((it) => {
      if (funcionarioSelecionado && it.funcionarioId !== funcionarioSelecionado) return false
      if (filtroTipo !== 'todos' && it.tipo !== filtroTipo) return false
      const t = busca.trim().toLowerCase()
      if (!t) return true
      return (
        it.funcionarioNome.toLowerCase().includes(t) ||
        it.matricula.toLowerCase().includes(t) ||
        formatBRDate(it.data).includes(t)
      )
    })
  }, [itens, funcionarioSelecionado, filtroTipo, busca])

  const selecionados = useMemo(
    () => itensFiltrados.filter((it) => edicoes[it.id]?.incluir),
    [itensFiltrados, edicoes],
  )

  const totalSelecionados = selecionados.length

  const todosVisiveisSelecionados =
    itensFiltrados.length > 0 && itensFiltrados.every((it) => edicoes[it.id]?.incluir)

  const marcarTodos = (incluir: boolean) => {
    setEdicoes((prev) => {
      const next = { ...prev }
      for (const it of itensFiltrados) {
        if (next[it.id]) next[it.id] = { ...next[it.id], incluir }
      }
      return next
    })
  }

  const marcarItem = (id: string, incluir: boolean) => {
    setEdicoes((prev) => ({ ...prev, [id]: { ...prev[id], incluir } }))
  }

  const atualizarItem = (id: string, patch: Partial<ItemEditavel>) => {
    setEdicoes((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  /**
   * Monta os registros a gravar a partir de um item conferido.
   * Registra SOMENTE as operações que o gestor expressamente conferiu —
   * operações 'manter' não geram gravação.
   */
  const montarRegistros = (it: InconsistenciaItem, ed: ItemEditavel): RegistroPrevio[] => {
    const ops = it.operacoesSugeridas.filter((o) => o.op !== 'manter')
    if (ops.length === 0) {
      // Sem sugestão de inclusão/anulação: a conferência do dia é registrada como justificativa
      return [
        {
          funcionario: it.funcionarioNome,
          funcionarioId: it.funcionarioId,
          data: it.data,
          op: 'incluir',
          hora: '',
          tipo: 'outro' as TipoMarcacao,
          justificativa: ed.justificativa.trim(),
        },
      ]
    }
    return ops.map((o, i) => ({
      funcionario: it.funcionarioNome,
      funcionarioId: it.funcionarioId,
      data: it.data,
      op: o.op,
      registroId: o.registroId,
      hora: o.op === 'incluir' ? ed.horarios[i] || o.hora : o.hora,
      tipo: o.tipo_marcacao,
      justificativa: ed.justificativa.trim(),
    }))
  }

  /**
   * Grava cada operação via fechamentoFolhaService.ajustarPonto — a ÚNICA via de
   * escrita (tratamentos_ponto; originais imutáveis; log de auditoria no servidor).
   */
  const gravarOperacoes = async (
    registros: RegistroPrevio[],
    qtdItensConferidos: number,
    done: () => void,
  ) => {
    setProcessando(true)
    let ok = 0
    let falhas = 0
    const erros: string[] = []
    for (const r of registros) {
      try {
        if (r.op === 'corrigir' && r.registroId) {
          // Correção atômica: anula o original + grava o novo horário (servidor cria os
          // dois tratamentos vinculados + log de auditoria em uma única transação)
          await fechamentoFolhaService.ajustarPonto({
            funcionario: r.funcionarioId,
            data_registro: r.data,
            hora_registro: r.hora,
            tipo: 'correcao',
            tipo_marcacao: r.tipo,
            justificativa: r.justificativa,
            registro: r.registroId,
            acao_tipo: 'corrigir',
          })
        } else if (r.op === 'anular' && r.registroId) {
          await fechamentoFolhaService.ajustarPonto({
            funcionario: r.funcionarioId,
            data_registro: r.data,
            hora_registro: r.hora,
            tipo: 'anulacao',
            justificativa: r.justificativa,
            registro: r.registroId,
            acao_tipo: 'anular',
          })
        } else {
          // inclusão de batida faltante / conferência sem operação de marcação
          await fechamentoFolhaService.ajustarPonto({
            funcionario: r.funcionarioId,
            data_registro: r.data,
            hora_registro: r.hora || undefined,
            tipo: r.op === 'anular' ? 'anulacao' : 'correcao',
            tipo_marcacao: r.tipo,
            justificativa: r.justificativa,
            acao_tipo: r.op === 'anular' ? 'anular' : 'incluir',
          })
        }
        ok++
      } catch (err: any) {
        falhas++
        erros.push(`${r.funcionario} — ${formatBRDate(r.data)}: ${err?.message || 'erro'}`)
      }
    }
    setProcessando(false)
    if (falhas === 0) {
      toast({
        title: `${ok} ajuste(s) gravado(s) com sucesso.`,
        description:
          'Os tratamentos já constam no espelho de ponto; os registros originais foram preservados.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
    } else if (ok === 0) {
      toast({
        title: 'Nenhum ajuste foi gravado',
        description: erros[0],
        variant: 'destructive',
      })
    } else {
      toast({
        title: `${ok} ajuste(s) gravado(s), ${falhas} falha(s).`,
        description: erros.slice(0, 3).join(' · '),
        variant: 'destructive',
      })
    }
    done()
    await carregar()
  }

  /** Marca itens como conferidos nesta sessão (indicador "Conferidas"). */
  const registrarConferidas = (ids: string[]) => {
    setConferidasSessao((prev) => {
      const next = new Set(prev)
      for (const id of ids) next.add(id)
      return next
    })
  }

  // Aprovação individual: prévia exata do item antes de gravar
  const abrirPreviaIndividual = (it: InconsistenciaItem) => {
    const ed = edicoes[it.id]
    if (!ed) return
    if (!ed.justificativa.trim()) {
      toast({
        title: 'Justificativa obrigatória',
        description: 'Descreva o motivo da conferência antes de gravar o ajuste.',
        variant: 'destructive',
      })
      return
    }
    if (ed.horarios.some((h) => !h.trim())) {
      toast({
        title: 'Horário corrigido obrigatório',
        description: 'Preencha o horário de cada batida antes de gravar o ajuste.',
        variant: 'destructive',
      })
      return
    }
    const registros = montarRegistros(it, ed)
    setPrevia({
      open: true,
      titulo: `Prévia do ajuste — ${it.funcionarioNome}, ${formatBRDate(it.data)}`,
      registros,
      acao: () =>
        gravarOperacoes(registros, 1, () => {
          marcarItem(it.id, false)
          registrarConferidas([it.id])
        }),
    })
  }

  // Aprovação em lote: prévia com TODOS os registros marcados (só do funcionário visível)
  const abrirPreviaLote = () => {
    if (selecionados.length === 0) {
      toast({
        title: 'Nenhum item selecionado',
        description: 'Marque ao menos um item para aprovar em lote.',
        variant: 'destructive',
      })
      return
    }
    const semJustificativa = selecionados.filter((it) => !edicoes[it.id]?.justificativa.trim())
    if (semJustificativa.length > 0) {
      toast({
        title: 'Justificativa obrigatória',
        description: `${semJustificativa.length} item(ns) sem justificativa (ex.: ${formatBRDate(semJustificativa[0].data)}).`,
        variant: 'destructive',
      })
      return
    }
    const registros: RegistroPrevio[] = []
    for (const it of selecionados) {
      registros.push(...montarRegistros(it, edicoes[it.id]))
    }
    const idsParaDesmarcar = selecionados.map((it) => it.id)
    const escopo = funcionarioAtual ? `de ${funcionarioAtual.nome}` : 'da competência (visão geral)'
    setPrevia({
      open: true,
      titulo: `Prévia da aprovação em lote ${escopo} — ${registros.length} registro(s)`,
      registros,
      acao: () =>
        gravarOperacoes(registros, selecionados.length, () => {
          setEdicoes((prev) => {
            const next = { ...prev }
            for (const id of idsParaDesmarcar) {
              if (next[id]) next[id] = { ...next[id], incluir: false }
            }
            return next
          })
          registrarConferidas(idsParaDesmarcar)
        }),
    })
  }

  // Reabrir / concluir o fechamento da competência (apenas admin)
  const alterarFechamento = async (
    acao: 'abrir_fechamento' | 'reabrir_fechamento' | 'encerrar_fechamento',
  ) => {
    setProcessando(true)
    try {
      const res = await fechamentoFolhaService.alterarStatus({
        competencia_ano: ano,
        competencia_mes: mes,
        acao,
        observacoes:
          acao === 'encerrar_fechamento'
            ? 'Fechamento concluído pela Conferência de Ponto'
            : 'Reabertura para conferência de marcações',
      })
      toast({
        title: res.message || 'Situação do fechamento atualizada.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      await carregar()
    } catch (err: any) {
      toast({
        title: 'Erro ao alterar fechamento',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setProcessando(false)
    }
  }

  const trocarMes = (delta: number) => {
    let m = mes + delta
    let a = ano
    if (m < 1) {
      m = 12
      a--
    }
    if (m > 12) {
      m = 1
      a++
    }
    setMes(m)
    setAno(a)
    setFuncionarioSelecionado('')
    setBuscaFuncionario('')
    limparSelecoes()
  }

  // Navegação entre funcionários (anterior / próximo na ordem alfabética)
  const indiceAtual = funcionariosOrdenados.findIndex((f) => f.id === funcionarioSelecionado)
  const temAnterior = indiceAtual > 0
  const temProximo = indiceAtual >= 0 && indiceAtual < funcionariosOrdenados.length - 1
  const navegarFuncionario = (delta: number) => {
    const alvo = funcionariosOrdenados[indiceAtual + delta]
    if (alvo) selecionarFuncionario(alvo.id)
  }

  const pendentesGerais = itens.length
  const conferidasGerais = conferidasSessao.size
  const pendenciasRestantesGerais = Math.max(0, pendentesGerais - conferidasGerais)
  const pendentesFuncionario = funcionarioSelecionado
    ? pendentesPorFuncionario.get(funcionarioSelecionado) || 0
    : 0
  const pendentesFuncionarioVisiveis = funcionarioSelecionado
    ? itensFiltrados.length
    : pendentesFuncionario
  const semPendenciasFuncionario = !!funcionarioAtual && pendentesFuncionarioVisiveis === 0

  return (
    <div className="p-3 md:p-6 lg:p-6 xl:p-8 space-y-4 w-full min-w-0">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-bold text-[#D4AF37] flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 shrink-0" />
            Conferência de Ponto
          </h1>
          <p className="text-sm text-amber-100/70 mt-0.5">
            {funcionarioAtual
              ? 'Conferência individual do funcionário selecionado. Nada é alterado automaticamente: cada ajuste exige conferência expressa, horário validado e justificativa.'
              : 'Inconsistências de marcação de todos os funcionários com vínculo na competência. Nada é alterado automaticamente: cada ajuste exige conferência expressa, horário validado e justificativa.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {fechamento && (
            <Badge
              variant="outline"
              className={
                competenciaFechada
                  ? 'bg-red-500/15 text-red-300 border-red-500/40 whitespace-nowrap'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 whitespace-nowrap'
              }
            >
              {competenciaFechada ? (
                <>
                  <Lock className="h-3 w-3 mr-1" /> Fechada
                </>
              ) : (
                <>
                  <LockOpen className="h-3 w-3 mr-1" /> Aberta para ajustes
                </>
              )}
            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={carregar}
            disabled={loading}
            className="border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/10"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Seleção de competência + filtros + seletor de funcionário */}
      <div className="flex flex-col xl:flex-row xl:items-end gap-3 min-w-0">
        <div className="flex items-end gap-2 shrink-0">
          <div className="space-y-1">
            <label className="text-xs text-amber-100/70">Mês</label>
            <Select
              value={String(mes)}
              onValueChange={(v) => {
                setMes(parseInt(v, 10))
                limparSelecoes()
              }}
            >
              <SelectTrigger className="w-32 bg-[#0F1520] border-[#D4AF37]/30 text-amber-50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-[#0F1520] border-[#D4AF37]/30">
                {MESES.map((nome, i) => (
                  <SelectItem key={i + 1} value={String(i + 1)}>
                    {nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor="conferencia-ano" className="text-xs text-amber-100/70">
              Ano
            </label>
            <Input
              id="conferencia-ano"
              type="number"
              min={2020}
              max={2100}
              value={ano}
              onChange={(e) => {
                setAno(parseInt(e.target.value, 10) || ano)
                limparSelecoes()
              }}
              className="w-20 bg-[#0F1520] border-[#D4AF37]/30 text-amber-50"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => trocarMes(-1)}
            className="border-[#D4AF37]/30 text-amber-100/80"
            aria-label="Mês anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => trocarMes(1)}
            className="border-[#D4AF37]/30 text-amber-100/80"
            aria-label="Mês seguinte"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        {/* Seletor pesquisável de funcionário (nome ou matrícula) */}
        <div className="flex-1 min-w-0 flex flex-col sm:flex-row gap-2 xl:justify-end">
          <div className="relative w-full sm:max-w-sm" ref={containerFuncRef}>
            <label
              htmlFor="conferencia-funcionario"
              className="text-xs text-amber-100/70 block mb-1"
            >
              Funcionário
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setListaAberta((v) => !v)}
                className="flex-1 min-w-0 h-9 px-3 rounded-md border border-[#D4AF37]/30 bg-[#0F1520] text-sm text-amber-50 flex items-center justify-between gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]/60"
                aria-haspopup="listbox"
                aria-expanded={listaAberta}
              >
                <span className="truncate">
                  {funcionarioAtual
                    ? `${funcionarioAtual.nome} — Mat. ${funcionarioAtual.matricula}`
                    : 'Todos os funcionários'}
                </span>
                <Users className="h-4 w-4 shrink-0 text-amber-100/50" />
              </button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navegarFuncionario(-1)}
                disabled={!temAnterior || loading}
                className="border-[#D4AF37]/30 text-amber-100/80 whitespace-nowrap"
                aria-label="Funcionário anterior"
                title="Funcionário anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navegarFuncionario(1)}
                disabled={!temProximo || loading}
                className="border-[#D4AF37]/30 text-amber-100/80 whitespace-nowrap"
                aria-label="Próximo funcionário"
                title="Próximo funcionário"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {listaAberta && (
              <div className="absolute z-40 mt-1 left-0 right-0 max-w-full rounded-md border border-[#D4AF37]/40 bg-[#0F1520] shadow-xl">
                <div className="flex items-center gap-2 px-3 py-2 border-b border-[#D4AF37]/20">
                  <Search className="h-4 w-4 text-amber-100/50 shrink-0" />
                  <Input
                    autoFocus
                    value={buscaFuncionario}
                    onChange={(e) => setBuscaFuncionario(e.target.value)}
                    placeholder="Pesquisar por nome ou matrícula…"
                    className="h-7 border-0 bg-transparent text-sm text-amber-50 px-0 focus-visible:ring-0"
                    aria-label="Pesquisar funcionário por nome ou matrícula"
                  />
                </div>
                <ul
                  role="listbox"
                  className="max-h-72 overflow-y-auto p-1"
                  aria-label="Funcionários da competência"
                >
                  <li>
                    <button
                      type="button"
                      role="option"
                      aria-selected={!funcionarioSelecionado}
                      onClick={() => selecionarFuncionario('')}
                      className={`w-full text-left px-3 py-2 rounded text-sm flex items-center justify-between gap-2 ${
                        !funcionarioSelecionado
                          ? 'bg-[#D4AF37]/15 text-[#D4AF37]'
                          : 'text-amber-50 hover:bg-[#1A2233]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Users className="h-4 w-4 shrink-0" /> Todos os funcionários
                      </span>
                      <span className="text-xs text-amber-100/50">{pendentesGerais} pend.</span>
                    </button>
                  </li>
                  {funcionariosFiltrados.map((f) => {
                    const pend = pendentesPorFuncionario.get(f.id) || 0
                    const sel = f.id === funcionarioSelecionado
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={sel}
                          onClick={() => selecionarFuncionario(f.id)}
                          className={`w-full text-left px-3 py-2 rounded text-sm flex items-center justify-between gap-2 ${
                            sel
                              ? 'bg-[#D4AF37]/15 text-[#D4AF37]'
                              : 'text-amber-50 hover:bg-[#1A2233]'
                          }`}
                        >
                          <span className="truncate">
                            {f.nome}{' '}
                            <span className="text-xs text-amber-100/50">Mat. {f.matricula}</span>
                          </span>
                          <Badge
                            variant="outline"
                            className={
                              pend > 0
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 shrink-0'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shrink-0'
                            }
                          >
                            {pend > 0 ? `${pend} pend.` : 'sem pendências'}
                          </Badge>
                        </button>
                      </li>
                    )
                  })}
                  {funcionariosFiltrados.length === 0 && (
                    <li className="px-3 py-3 text-sm text-amber-100/50">
                      Nenhum funcionário encontrado para a busca.
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
          <div className="w-full sm:w-48">
            <label htmlFor="conferencia-tipo" className="text-xs text-amber-100/70 block mb-1">
              Tipo de inconsistência
            </label>
            <Select value={filtroTipo} onValueChange={(v) => setFiltroTipo(v as typeof filtroTipo)}>
              <SelectTrigger
                id="conferencia-tipo"
                className="w-full bg-[#0F1520] border-[#D4AF37]/30 text-amber-50"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-[#0F1520] border-[#D4AF37]/30">
                <SelectItem value="todos">Todos os tipos</SelectItem>
                {Object.entries(TIPO_LABEL).map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Indicadores gerais + individuais */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[11px] uppercase tracking-wide text-amber-100/50 w-full sm:w-auto">
            Visão geral da competência ({MESES[mes - 1]}/{ano})
          </span>
          <div className="flex flex-wrap gap-2">
            <Indicador
              titulo="Funcionários da competência"
              valor={funcionarios.length}
              icone={<Users className="h-3.5 w-3.5" />}
            />
            <Indicador
              titulo="Inconsistências gerais"
              valor={pendentesGerais}
              icone={<AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
            />
            <Indicador
              titulo="Conferidas (sessão)"
              valor={conferidasGerais}
              icone={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
            />
            <Indicador
              titulo="Pendências gerais"
              valor={pendenciasRestantesGerais}
              icone={<CalendarDays className="h-3.5 w-3.5 text-red-400" />}
            />
          </div>
        </div>
        {funcionarioAtual && (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-[11px] uppercase tracking-wide text-[#D4AF37]/70 w-full sm:w-auto">
              Funcionário selecionado
            </span>
            <div className="flex flex-wrap gap-2">
              <Indicador
                titulo={`Pendências de ${funcionarioAtual.nome}`}
                valor={pendentesFuncionario}
                icone={<User className="h-3.5 w-3.5" />}
                destaque="border-[#7C3AED]/40 bg-[#7C3AED]/10"
              />
              <Indicador
                titulo="Pendências visíveis (filtro)"
                valor={pendentesFuncionarioVisiveis}
                icone={<ClipboardCheck className="h-3.5 w-3.5" />}
                destaque="border-[#7C3AED]/40 bg-[#7C3AED]/10"
              />
              <Indicador
                titulo="Selecionados p/ aprovação"
                valor={totalSelecionados}
                icone={<CheckSquare className="h-3.5 w-3.5" />}
                destaque="border-[#7C3AED]/40 bg-[#7C3AED]/10"
              />
              <Indicador
                titulo="Conferidas (sessão)"
                valor={conferidasGerais}
                icone={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                destaque="border-[#7C3AED]/40 bg-[#7C3AED]/10"
              />
            </div>
          </div>
        )}
      </div>

      {/* Ações de lote + fechamento */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 rounded-lg border border-[#D4AF37]/20 bg-[#0F1520] p-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3 text-sm text-amber-100/80 min-w-0">
          {funcionarioAtual ? (
            <span className="flex items-center gap-1.5 min-w-0">
              <User className="h-4 w-4 text-[#7C3AED]" />
              <span className="font-medium text-amber-50 truncate">
                {funcionarioAtual.nome} (Mat. {funcionarioAtual.matricula})
              </span>
              <span className="text-amber-100/50 text-xs">
                — conferência individual · {itensFiltrados.length} registro(s) visível(is)
              </span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[#D4AF37]" />
              Visão geral de todos os funcionários · {itensFiltrados.length} registro(s)
            </span>
          )}
          <span className="text-amber-100/50 text-xs">
            Tolerância de divergência: {TOLERANCIA_DIVERGENCIA_MIN} min
          </span>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {funcionarioAtual && (
            <Button
              variant="outline"
              size="sm"
              onClick={voltarVisaoGeral}
              className="border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/10"
            >
              <Users className="h-4 w-4 mr-2" />
              Voltar à visão geral
            </Button>
          )}
          {competenciaFechada && isAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => alterarFechamento('reabrir_fechamento')}
              disabled={processando}
              className="border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
            >
              <LockOpen className="h-4 w-4 mr-2" />
              Reabrir competência
            </Button>
          )}
          {!competenciaFechada && isAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => alterarFechamento('encerrar_fechamento')}
              disabled={processando}
              className="border-red-500/40 text-red-300 hover:bg-red-500/10"
            >
              <Lock className="h-4 w-4 mr-2" />
              Concluir fechamento
            </Button>
          )}
          <Button
            size="sm"
            onClick={abrirPreviaLote}
            disabled={processando || competenciaFechada || totalSelecionados === 0}
            className="bg-[#D4AF37] text-black hover:bg-[#D4AF37]/85"
          >
            <CheckCircle2 className="h-4 w-4 mr-2" />
            Aprovar selecionados ({totalSelecionados})
          </Button>
        </div>
      </div>

      {/* Tabela do requisito */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-amber-100/60">
          <Loader2 className="h-6 w-6 mr-3 animate-spin" />
          Carregando conferência de {MESES[mes - 1]}/{ano}…
        </div>
      ) : semPendenciasFuncionario ? (
        /* Funcionário sem pendências (nenhuma na competência ou nenhuma sob os filtros atuais) */
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-8 text-center">
          <CheckCircle2 className="h-10 w-10 mx-auto text-emerald-400 mb-3" />
          <p className="text-emerald-300 font-medium">
            {funcionarioAtual!.nome} não possui inconsistências pendentes em {MESES[mes - 1]}/{ano}
            {pendentesFuncionario === 0 ? '' : ' com os filtros atuais'}.
          </p>
          <p className="text-sm text-amber-100/60 mt-1">
            {pendentesFuncionario === 0
              ? 'Todas as marcações estão conferidas. Use os botões de navegação para conferir o próximo funcionário.'
              : `Existem ${pendentesFuncionario} pendência(s) para este funcionário fora do filtro atual.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFiltroTipo('todos')
                setBusca('')
              }}
              disabled={filtroTipo === 'todos' && !busca.trim()}
              className="border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/10"
            >
              Limpar filtros
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navegarFuncionario(1)}
              disabled={!temProximo}
              className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
            >
              Próximo funcionário
              <ChevronRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        </div>
      ) : itensFiltrados.length === 0 ? (
        <div className="rounded-lg border border-[#D4AF37]/20 bg-[#0F1520] p-8 text-center">
          <CalendarDays className="h-10 w-10 mx-auto text-[#D4AF37]/50 mb-3" />
          <p className="text-amber-100/80 font-medium">
            Nenhuma inconsistência encontrada em {MESES[mes - 1]}/{ano}
            {funcionarioAtual ? ` para ${funcionarioAtual.nome}` : ''} com os filtros atuais.
          </p>
          <p className="text-sm text-amber-100/50 mt-1">
            Ajuste o filtro de tipo de inconsistência ou retorne à visão geral.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-[#D4AF37]/20 bg-[#0F1520] min-w-0">
          {/* Cabeçalho do painel quando um funcionário está selecionado */}
          {funcionarioAtual && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#D4AF37]/20">
              <div className="min-w-0">
                <p className="font-semibold text-amber-50 truncate">
                  {funcionarioAtual.nome}{' '}
                  <span className="text-xs font-normal text-amber-100/50">
                    Mat. {funcionarioAtual.matricula}
                  </span>
                </p>
                <p className="text-xs text-amber-100/50">
                  Conferência individual · {MESES[mes - 1]}/{ano}
                </p>
              </div>
              <Badge
                variant="outline"
                className="bg-[#7C3AED]/15 text-purple-300 border-[#7C3AED]/40 whitespace-nowrap"
              >
                Modo individual
              </Badge>
            </div>
          )}
          <div className="max-h-[60vh] overflow-y-auto overflow-x-hidden">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-[#0F1520]">
                <TableRow className="border-[#D4AF37]/20 hover:bg-transparent">
                  <TableHead className="w-10 pl-3 pr-0 text-amber-100/80">
                    <Checkbox
                      checked={todosVisiveisSelecionados}
                      onCheckedChange={(v) => marcarTodos(v === true)}
                      aria-label="Selecionar todos os itens filtrados"
                    />
                  </TableHead>
                  <TableHead className="text-amber-100/80 min-w-[92px]">Data</TableHead>
                  <TableHead className="text-amber-100/80 min-w-[130px]">
                    Jornada prevista
                  </TableHead>
                  <TableHead className="text-amber-100/80 min-w-[90px]">
                    Marcações originais
                  </TableHead>
                  <TableHead className="text-amber-100/80 min-w-[150px]">
                    Tipo de inconsistência
                  </TableHead>
                  <TableHead className="text-amber-100/80 min-w-[130px]">
                    Horários sugeridos
                  </TableHead>
                  <TableHead className="text-amber-100/80 min-w-[110px]">Situação</TableHead>
                  <TableHead className="text-amber-100/80 min-w-[150px] pr-3">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itensFiltrados.map((it) => {
                  const ed = edicoes[it.id]
                  const temOpGravacao = it.operacoesSugeridas.some((o) => o.op !== 'manter')
                  const detalhe = detalheAberto === it.id
                  return (
                    <React.Fragment key={it.id}>
                      <TableRow className="border-[#D4AF]/10 border-[#D4AF37]/10 align-top">
                        <TableCell className="pl-3 pr-0">
                          <Checkbox
                            checked={ed?.incluir || false}
                            onCheckedChange={(v) => atualizarItem(it.id, { incluir: v === true })}
                            aria-label={`Selecionar item de ${it.funcionarioNome} em ${formatBRDate(it.data)}`}
                          />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-amber-50">
                          {formatBRDate(it.data)}
                          <div className="text-xs text-amber-100/50">{it.diaSemanaLabel}</div>
                        </TableCell>
                        <TableCell className="text-amber-100/80 text-xs whitespace-nowrap">
                          {it.jornadaPrevistaTexto}
                        </TableCell>
                        <TableCell>
                          {it.marcacoesOriginais.length === 0 ? (
                            <span className="text-xs text-amber-100/40 italic">Nenhuma batida</span>
                          ) : (
                            <div className="flex flex-wrap gap-x-1.5">
                              {it.marcacoesOriginais.map((m) => (
                                <span
                                  key={m.id}
                                  className={`font-mono text-xs ${m.anulado ? 'line-through text-amber-100/35' : 'text-amber-50'}`}
                                  title={`origem: ${m.origem}${m.anulado ? ' · ANULADO' : ''}`}
                                >
                                  {m.hora}
                                </span>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="min-w-0">
                          <TipoBadge tipo={it.tipo} />
                          <button
                            type="button"
                            onClick={() => setDetalheAberto(detalhe ? null : it.id)}
                            className="block text-left text-xs text-amber-100/70 mt-1 underline decoration-dotted underline-offset-2 hover:text-[#D4AF37] break-words"
                            aria-expanded={detalhe}
                          >
                            {detalhe ? 'Ocultar detalhes' : 'Ver detalhes'}
                          </button>
                        </TableCell>
                        <TableCell>
                          {temOpGravacao ? (
                            <div className="flex flex-col gap-1">
                              {it.operacoesSugeridas
                                .filter((o) => o.op !== 'manter')
                                .map((o, i) => (
                                  <div key={i} className="flex items-center gap-1.5">
                                    <span className="text-[10px] text-amber-100/50 w-14 shrink-0 whitespace-nowrap">
                                      {TIPO_BATIDA_LABEL[o.tipo_marcacao]}
                                    </span>
                                    <Input
                                      type="time"
                                      value={ed?.horarios[i] || ''}
                                      onChange={(e) => {
                                        const novos = [...(ed?.horarios || [])]
                                        novos[i] = e.target.value
                                        atualizarItem(it.id, { horarios: novos })
                                      }}
                                      className="w-[92px] bg-[#070B11] border-[#D4AF37]/30 text-amber-50"
                                      aria-label={`Horário corrigido (${TIPO_BATIDA_LABEL[o.tipo_marcacao]}) de ${it.funcionarioNome} em ${formatBRDate(it.data)}`}
                                      disabled={competenciaFechada}
                                    />
                                  </div>
                                ))}
                            </div>
                          ) : (
                            <span className="text-xs text-amber-100/40 italic">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {ed?.incluir ? (
                            <Badge
                              variant="outline"
                              className="bg-purple-500/15 text-purple-300 border-purple-500/40 whitespace-nowrap"
                            >
                              Selecionado p/ lote
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-amber-500/10 text-amber-300 border-amber-500/30 whitespace-nowrap"
                            >
                              Pendente
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="pr-3">
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => abrirPreviaIndividual(it)}
                              disabled={
                                processando ||
                                competenciaFechada ||
                                !ed?.justificativa.trim() ||
                                (temOpGravacao && (ed?.horarios || []).some((h) => !h.trim()))
                              }
                              className="border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/10 whitespace-nowrap"
                            >
                              <CheckCircle2 className="h-4 w-4 mr-1.5" />
                              Aprovar
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDetalheAberto(detalhe ? null : it.id)}
                              className="text-amber-100/70 hover:text-[#D4AF37] hover:bg-[#D4AF37]/10 whitespace-nowrap"
                              aria-expanded={detalhe}
                            >
                              {detalhe ? 'Fechar' : 'Detalhes'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      {/* Linha expansível: descrição, sugestão e justificativa (campo longo) */}
                      {detalhe && (
                        <TableRow className="border-[#D4AF37]/10 bg-[#070B11] hover:bg-[#070B11]">
                          <TableCell colSpan={8} className="px-6 py-3">
                            <div className="grid gap-3 md:grid-cols-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wide">
                                  Inconsistência
                                </p>
                                <p className="text-sm text-amber-100/80 break-words mt-1">
                                  {it.descricao}
                                </p>
                                {!funcionarioSelecionado && (
                                  <p className="text-xs text-amber-100/50 mt-1">
                                    Funcionário: {it.funcionarioNome} (Mat. {it.matricula})
                                  </p>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wide">
                                  Sugestão
                                </p>
                                <p className="text-sm text-amber-100/80 break-words mt-1">
                                  {it.sugestao}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <label
                                  htmlFor={`just-${it.id}`}
                                  className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wide"
                                >
                                  Justificativa da conferência
                                </label>
                                <Input
                                  id={`just-${it.id}`}
                                  value={ed?.justificativa || ''}
                                  onChange={(e) =>
                                    atualizarItem(it.id, { justificativa: e.target.value })
                                  }
                                  placeholder="Justificativa obrigatória…"
                                  className="mt-1 bg-[#0F1520] border-[#D4AF37]/30 text-amber-50"
                                  disabled={competenciaFechada}
                                />
                                <p className="text-[11px] text-amber-100/50 mt-1">
                                  A justificativa acompanha o ajuste gravado (auditoria) e fica
                                  visível no Espelho de Ponto.
                                </p>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Prévia antes de gravar */}
      <DialogPrevia
        open={previa.open}
        onOpenChange={(open) => setPrevia((p) => ({ ...p, open }))}
        titulo={previa.titulo}
        registros={previa.registros}
        processando={processando}
        onConfirm={() => previa.acao()}
      />
    </div>
  )
}

export default ConferenciaPonto
