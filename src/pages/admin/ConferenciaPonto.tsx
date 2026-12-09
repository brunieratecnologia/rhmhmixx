import React, { useState, useEffect, useCallback, useMemo } from 'react'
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
  ShieldAlert,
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
                  <TableCell
                    className="text-amber-100/80 max-w-[220px] truncate"
                    title={r.justificativa}
                  >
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
  const [totalFuncionarios, setTotalFuncionarios] = useState(0)

  // Estado editável por item (horário corrigido, justificativa, incluir no lote)
  const [edicoes, setEdicoes] = useState<Record<string, ItemEditavel>>({})

  // Filtros de visualização
  const [busca, setBusca] = useState('')
  const [filtroTipo, setFiltroTipo] = useState<'todos' | InconsistenciaItem['tipo']>('todos')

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
      setTotalFuncionarios(res.funcionarios.length)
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
    } finally {
      setLoading(false)
    }
  }, [ano, mes, toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const itensFiltrados = useMemo(() => {
    return itens.filter((it) => {
      if (filtroTipo !== 'todos' && it.tipo !== filtroTipo) return false
      const t = busca.trim().toLowerCase()
      if (!t) return true
      return (
        it.funcionarioNome.toLowerCase().includes(t) ||
        it.matricula.toLowerCase().includes(t) ||
        formatBRDate(it.data).includes(t)
      )
    })
  }, [itens, busca, filtroTipo])

  const selecionados = useMemo(
    () => itensFiltrados.filter((it) => edicoes[it.id]?.incluir),
    [itensFiltrados, edicoes],
  )

  const totalSelecionados = useMemo(
    () => itensFiltrados.filter((it) => edicoes[it.id]?.incluir).length,
    [itensFiltrados, edicoes],
  )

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
  const gravarOperacoes = async (registros: RegistroPrevio[], done: () => void) => {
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
      acao: () => gravarOperacoes(registros, () => marcarItem(it.id, false)),
    })
  }

  // Aprovação em lote: prévia com TODOS os registros marcados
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
        description: `${semJustificativa.length} item(ns) sem justificativa (ex.: ${semJustificativa[0].funcionarioNome}, ${formatBRDate(semJustificativa[0].data)}).`,
        variant: 'destructive',
      })
      return
    }
    const registros: (PropsPrevia['registros'][number] & { funcionarioId: string })[] = []
    for (const it of selecionados) {
      registros.push(...montarRegistros(it, edicoes[it.id]))
    }
    const idsParaDesmarcar = selecionados.map((it) => it.id)
    setPrevia({
      open: true,
      titulo: `Prévia da aprovação em lote — ${registros.length} registro(s)`,
      registros,
      acao: () =>
        gravarOperacoes(registros, () => {
          setEdicoes((prev) => {
            const next = { ...prev }
            for (const id of idsParaDesmarcar) {
              if (next[id]) next[id] = { ...next[id], incluir: false }
            }
            return next
          })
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
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#D4AF37] flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6" />
            Conferência de Ponto
          </h1>
          <p className="text-sm text-amber-100/70 mt-1">
            Inconsistências de marcação de todos os funcionários com vínculo na competência —{' '}
            {totalFuncionarios} funcionário(s). Nada é alterado automaticamente: cada ajuste exige
            conferência expressa, horário validado e justificativa.
          </p>
        </div>
        <div className="flex items-center gap-2">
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

      {/* Seleção de competência + filtros */}
      <div className="flex flex-col lg:flex-row lg:items-end gap-4">
        <div className="flex items-end gap-2">
          <div className="space-y-1.5">
            <label className="text-xs text-amber-100/70">Mês</label>
            <Select value={String(mes)} onValueChange={(v) => setMes(parseInt(v, 10))}>
              <SelectTrigger className="w-36 bg-[#0F1520] border-[#D4AF37]/30 text-amber-50">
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
          <div className="space-y-1.5">
            <label htmlFor="conferencia-ano" className="text-xs text-amber-100/70">
              Ano
            </label>
            <Input
              id="conferencia-ano"
              type="number"
              min={2020}
              max={2100}
              value={ano}
              onChange={(e) => setAno(parseInt(e.target.value, 10) || ano)}
              className="w-24 bg-[#0F1520] border-[#D4AF37]/30 text-amber-50"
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

        <div className="flex-1 flex flex-col sm:flex-row gap-2 lg:justify-end">
          <Input
            placeholder="Buscar por funcionário, matrícula ou data (DD/MM/AAAA)…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="sm:max-w-xs bg-[#0F1520] border-[#D4AF37]/30 text-amber-50"
            aria-label="Buscar inconsistências"
          />
          <Select value={filtroTipo} onValueChange={(v) => setFiltroTipo(v as typeof filtroTipo)}>
            <SelectTrigger className="sm:w-56 bg-[#0F1520] border-[#D4AF37]/30 text-amber-50">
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

      {/* Resumo + ações de fechamento */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 rounded-lg border border-[#D4AF37]/20 bg-[#0F1520] p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm text-amber-100/80">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            {itens.length} inconsistência(s) na competência
          </span>
          <span className="flex items-center gap-1.5">
            <CheckSquare className="h-4 w-4 text-[#D4AF37]" />
            {totalSelecionados} selecionado(s)
          </span>
          <span className="text-amber-100/50 text-xs">
            Tolerância de divergência: {TOLERANCIA_DIVERGENCIA_MIN} min
          </span>
        </div>
        <div className="flex gap-2">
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
      ) : itensFiltrados.length === 0 ? (
        <div className="rounded-lg border border-[#D4AF37]/20 bg-[#0F1520] p-10 text-center">
          <CalendarDays className="h-10 w-10 mx-auto text-[#D4AF37]/50 mb-3" />
          <p className="text-amber-100/80 font-medium">
            Nenhuma inconsistência encontrada em {MESES[mes - 1]}/{ano}
          </p>
          <p className="text-sm text-amber-100/50 mt-1">
            Todas as marcações dos funcionários com vínculo na competência estão conferidas.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-[#D4AF37]/20 bg-[#0F1520] overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-[#D4AF37]/20 hover:bg-transparent">
                <TableHead className="w-10 text-amber-100/80">
                  <Checkbox
                    checked={
                      itensFiltrados.length > 0 &&
                      itensFiltrados.every((it) => edicoes[it.id]?.incluir)
                    }
                    onCheckedChange={(v) => marcarTodos(v === true)}
                    aria-label="Selecionar todos os itens filtrados"
                  />
                </TableHead>
                <TableHead className="text-amber-100/80">Funcionário</TableHead>
                <TableHead className="text-amber-100/80">Data</TableHead>
                <TableHead className="text-amber-100/80">Jornada prevista</TableHead>
                <TableHead className="text-amber-100/80">Marcações originais</TableHead>
                <TableHead className="text-amber-100/80">Inconsistência</TableHead>
                <TableHead className="text-amber-100/80">Sugestão de ajuste</TableHead>
                <TableHead className="text-amber-100/80">Horário corrigido</TableHead>
                <TableHead className="text-amber-100/80 min-w-[220px]">Justificativa</TableHead>
                <TableHead className="text-amber-100/80">Situação</TableHead>
                <TableHead className="text-amber-100/80">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {itensFiltrados.map((it) => {
                const ed = edicoes[it.id]
                const temOpGravacao = it.operacoesSugeridas.some((o) => o.op !== 'manter')
                return (
                  <TableRow key={it.id} className="border-[#D4AF37]/10">
                    <TableCell>
                      <Checkbox
                        checked={ed?.incluir || false}
                        onCheckedChange={(v) => atualizarItem(it.id, { incluir: v === true })}
                        aria-label={`Selecionar item de ${it.funcionarioNome} em ${formatBRDate(it.data)}`}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="font-medium text-amber-50">{it.funcionarioNome}</div>
                      <div className="text-xs text-amber-100/50">Mat. {it.matricula}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-amber-50">
                      {formatBRDate(it.data)}
                      <div className="text-xs text-amber-100/50">{it.diaSemanaLabel}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-amber-100/80 text-xs">
                      {it.jornadaPrevistaTexto}
                    </TableCell>
                    <TableCell>
                      {it.marcacoesOriginais.length === 0 ? (
                        <span className="text-xs text-amber-100/40 italic">Nenhuma batida</span>
                      ) : (
                        <div className="flex flex-col gap-0.5">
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
                    <TableCell>
                      <TipoBadge tipo={it.tipo} />
                      <p className="text-xs text-amber-100/70 mt-1 max-w-[240px]">{it.descricao}</p>
                    </TableCell>
                    <TableCell>
                      <p className="text-xs text-amber-100/70 max-w-[240px]">{it.sugestao}</p>
                    </TableCell>
                    <TableCell>
                      {temOpGravacao ? (
                        <div className="flex flex-col gap-1">
                          {it.operacoesSugeridas
                            .filter((o) => o.op !== 'manter')
                            .map((o, i) => (
                              <div key={i} className="flex items-center gap-1.5">
                                <span className="text-[10px] text-amber-100/50 w-14 whitespace-nowrap">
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
                                  className="w-24 bg-[#070B11] border-[#D4AF37]/30 text-amber-50"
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
                      <Input
                        value={ed?.justificativa || ''}
                        onChange={(e) => atualizarItem(it.id, { justificativa: e.target.value })}
                        placeholder="Justificativa obrigatória…"
                        className="min-w-[200px] bg-[#070B11] border-[#D4AF37]/30 text-amber-50"
                        aria-label={`Justificativa de ${it.funcionarioNome} em ${formatBRDate(it.data)}`}
                        disabled={competenciaFechada}
                      />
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
                          Pendente de conferência
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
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
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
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
