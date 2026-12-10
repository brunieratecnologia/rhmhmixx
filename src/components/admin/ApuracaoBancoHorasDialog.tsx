import { useEffect, useMemo, useState } from 'react'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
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
  calcularPreviaApuracao,
  gravarApuracao,
  type PreviaApuracaoResultado,
  type PreviaApuracaoFuncionario,
} from '@/services/apuracaoBancoHorasService'
import { minutesToSignedString, minutesToTimeString } from '@/lib/calculoHoras'
import { formatBRDate } from '@/lib/formatters'
import { useToast } from '@/hooks/use-toast'
import {
  AlertTriangle,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  ShieldAlert,
  Timer,
  Users,
  XCircle,
} from 'lucide-react'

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

const TODOS = '__TODOS__'

interface EstadoPorFuncionario {
  status: 'ok' | 'erro'
  mensagem: string
}

interface ApuracaoBancoHorasDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mes: number
  ano: number
  /** Recarrega os dados do Banco de Horas após a gravação. */
  onGravado: () => unknown | Promise<unknown>
}

/**
 * HOTFIX 07B — Diálogo "Apurar Banco de Horas".
 * Prévia (calcularPreviaApuracao) → confirmação administrativa →
 * gravação idempotente (gravarApuracao) → recarga da tela.
 */
export function ApuracaoBancoHorasDialog({
  open,
  onOpenChange,
  mes,
  ano,
  onGravado,
}: ApuracaoBancoHorasDialogProps) {
  const { toast } = useToast()

  const [escopo, setEscopo] = useState<string>(TODOS)
  const [previa, setPrevia] = useState<PreviaApuracaoResultado | null>(null)
  const [carregandoPrevia, setCarregandoPrevia] = useState(false)
  const [erroPrevia, setErroPrevia] = useState('')
  const [confirma, setConfirma] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [resultados, setResultados] = useState<EstadoPorFuncionario[]>([])
  const [resumoGravacao, setResumoGravacao] = useState('')
  const [erroGravacao, setErroGravacao] = useState('')

  const competenciaLabel = `${MESES[mes - 1]} de ${ano}`
  const competenciaFechada = previa ? !previa.competenciaAberta : false

  const itensSelecionados = useMemo(() => {
    if (!previa) return []
    if (escopo === TODOS) return previa.itens
    return previa.itens.filter((i) => i.funcionarioId === escopo)
  }, [previa, escopo])

  const itemIndividual = useMemo(
    () => (escopo !== TODOS ? itensSelecionados[0] || null : null),
    [escopo, itensSelecionados],
  )

  const temPendentes = itensSelecionados.some((i) => i.diasPendentes.length > 0)

  // Reset + prévia quando o diálogo abre ou a competência muda
  useEffect(() => {
    if (!open) return
    setEscopo(TODOS)
    setPrevia(null)
    setErroPrevia('')
    setConfirma(false)
    setResultados([])
    setResumoGravacao('')
    setErroGravacao('')
    let cancelado = false
    setCarregandoPrevia(true)
    calcularPreviaApuracao(ano, mes)
      .then((r) => {
        if (!cancelado) setPrevia(r)
      })
      .catch((err: unknown) => {
        console.error('Erro ao calcular prévia da apuração:', err)
        if (!cancelado) {
          setErroPrevia(
            err instanceof Error && err.message
              ? err.message
              : 'Não foi possível calcular a prévia da apuração. Tente novamente.',
          )
        }
      })
      .finally(() => {
        if (!cancelado) setCarregandoPrevia(false)
      })
    return () => {
      cancelado = true
    }
  }, [open, ano, mes])

  const selecionaEscopo = (valor: string) => {
    setEscopo(valor)
    setConfirma(false)
    setResultados([])
    setResumoGravacao('')
    setErroGravacao('')
  }

  /** Gravação com trava contra duplo clique e resultado por funcionário. */
  const handleConfirmar = async () => {
    if (gravando || competenciaFechada || !previa) return
    if (itensSelecionados.length === 0) return
    if (escopo !== TODOS && !confirma) return

    setGravando(true)
    setErroGravacao('')

    const estados: EstadoPorFuncionario[] = []
    let okCount = 0

    for (const item of itensSelecionados) {
      try {
        await gravarApuracao(ano, mes, [item])
        estados.push({ status: 'ok', mensagem: 'Apurado com sucesso' })
        okCount++
      } catch (err: unknown) {
        console.error(`Erro ao gravar apuração de ${item.nome}:`, err)
        estados.push({
          status: 'erro',
          mensagem:
            err instanceof Error && err.message
              ? err.message
              : 'Falha na gravação (verifique se a competência está aberta).',
        })
      }
    }

    setResultados(estados)

    if (okCount === itensSelecionados.length) {
      setResumoGravacao(
        escopo === TODOS
          ? `Apuração gravada para ${okCount} de ${okCount} funcionário(s) da competência.`
          : `Apuração de ${itensSelecionados[0].nome} gravada com sucesso.`,
      )
      toast({
        title: 'Apuração gravada',
        description: `Banco de horas atualizado para a competência ${MESES[mes - 1]}/${ano}.`,
        className: 'bg-emerald-950 text-emerald-100 border-emerald-800',
      })
    } else {
      setErroGravacao(
        `${itensSelecionados.length - okCount} de ${itensSelecionados.length} funcionário(s) apresentaram erro na gravação. Confira a lista abaixo.`,
      )
      toast({
        title: 'Apuração parcial',
        description: `${okCount} gravado(s), ${itensSelecionados.length - okCount} com erro — detalhes no diálogo.`,
        variant: 'destructive',
      })
    }

    setGravando(false)
    await onGravado()
  }

  const podeConfirmar = Boolean(
    previa &&
    itensSelecionados.length > 0 &&
    !competenciaFechada &&
    !gravando &&
    (escopo === TODOS || confirma),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl w-[calc(100vw-2rem)] max-h-[92dvh] overflow-hidden flex flex-col p-0 bg-[#0F1624] text-amber-50 border-[#D4AF37]/30 shadow-2xl">
        <DialogHeader className="p-5 pb-4 border-b border-[#D4AF37]/20 bg-[#070B11] shrink-0">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[#7C3AED]/20 border border-[#7C3AED]/30 text-[#D4AF37]">
              <Timer className="h-4 w-4" aria-hidden="true" />
            </span>
            <DialogTitle className="text-base font-bold text-amber-50">
              Apurar Banco de Horas
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-slate-400 mt-1">
            Competência <strong className="text-amber-100">{competenciaLabel}</strong> — a apuração
            reprocessa a competência pelo motor oficial do espelho e grava apenas os lançamentos
            automáticos; pagamentos, compensações, ajustes e estornos são preservados.
          </DialogDescription>
        </DialogHeader>

        {/* Corpo com rolagem vertical própria — sem rolagem horizontal */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Bloqueio: competência fechada */}
          {competenciaFechada && (
            <div
              className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/40 p-3"
              role="alert"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <p className="text-xs text-red-200">
                A competência {competenciaLabel} está <strong>fechada</strong>. A gravação está
                bloqueada — reabra o fechamento da folha para apurar.
              </p>
            </div>
          )}

          {/* Seleção de escopo (funcionário único ou todos) */}
          <div className="grid gap-1.5">
            <Label htmlFor="apuracao-escopo" className="text-xs font-semibold text-amber-100">
              Funcionário
            </Label>
            <Select value={escopo} onValueChange={selecionaEscopo}>
              <SelectTrigger
                id="apuracao-escopo"
                className="h-10 bg-[#070B11] text-xs border-[#D4AF37]/25 text-amber-100"
              >
                <Users className="mr-1.5 h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
                <SelectValue placeholder="Selecione o funcionário" />
              </SelectTrigger>
              <SelectContent className="bg-[#0F1624] border-[#D4AF37]/30 text-amber-50">
                <SelectItem value={TODOS}>
                  Todos os funcionários vinculados à competência
                </SelectItem>
                {(previa?.itens || []).map((f) => (
                  <SelectItem key={f.funcionarioId} value={f.funcionarioId}>
                    {f.nome} — {f.matricula}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-slate-400">
              A prévia usa a competência já selecionada na tela: {competenciaLabel}.
            </p>
          </div>

          {/* Carregamento da prévia */}
          {carregandoPrevia && (
            <div
              className="flex items-center justify-center gap-2 py-8 text-slate-300"
              role="status"
            >
              <Loader2 className="h-5 w-5 animate-spin text-[#D4AF37]" aria-hidden="true" />
              <span className="text-xs font-semibold">
                Calculando prévia com o motor oficial do espelho...
              </span>
            </div>
          )}

          {/* Erro da prévia */}
          {!carregandoPrevia && erroPrevia && (
            <div
              className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/40 p-3"
              role="alert"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <p className="text-xs text-red-200">{erroPrevia}</p>
            </div>
          )}

          {/* Prévia carregada */}
          {!carregandoPrevia && !erroPrevia && previa && (
            <>
              {itensSelecionados.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D4AF37]/20 bg-[#070B11]/50 py-8 text-center">
                  <Info className="mx-auto mb-2 h-7 w-7 text-slate-500" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-300">
                    Nenhum dado de apuração para a seleção atual.
                  </p>
                </div>
              ) : (
                <>
                  {/* Resultados provisórios quando há dias pendentes */}
                  {temPendentes && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                        aria-hidden="true"
                      />
                      <p className="text-xs text-amber-200">
                        <strong>Resultado provisório:</strong> existe(m){' '}
                        {itensSelecionados.reduce((t, i) => t + i.diasPendentes.length, 0)} dia(s)
                        pendente(s) de conferência de ponto. Dias com marcação incompleta não geram
                        crédito nem débito definitivo — reapure após concluir a conferência.
                      </p>
                    </div>
                  )}

                  {/* Prévia individual — todos os campos exigidos */}
                  {itemIndividual && (
                    <div className="space-y-3 rounded-xl border border-[#D4AF37]/30 bg-[#070B11] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-amber-50">{itemIndividual.nome}</p>
                          <p className="text-[11px] text-slate-400">
                            Matrícula {itemIndividual.matricula} • Jornada{' '}
                            {itemIndividual.jornadaNome}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#7C3AED]/40 bg-[#7C3AED]/20 px-2 py-1 text-[11px] font-semibold text-amber-200">
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                          {competenciaLabel}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        <Valor
                          rotulo="Horas previstas"
                          valor={minutesToTimeString(Math.max(0, itemIndividual.previstoMinutos))}
                          tom="text-amber-100"
                        />
                        <Valor
                          rotulo="Horas realizadas"
                          valor={minutesToTimeString(Math.max(0, itemIndividual.realizadoMinutos))}
                          tom="text-amber-100"
                        />
                        <Valor
                          rotulo="Diferença bruta (realizado − previsto)"
                          valor={minutesToSignedString(itemIndividual.diferencaBrutaMinutos)}
                          tom={
                            itemIndividual.diferencaBrutaMinutos < 0
                              ? 'text-red-400'
                              : 'text-emerald-400'
                          }
                        />
                        <Valor
                          rotulo="Créditos oficiais"
                          valor={minutesToTimeString(itemIndividual.creditosMinutos)}
                          tom="text-emerald-400"
                        />
                        <Valor
                          rotulo="Débitos oficiais"
                          valor={
                            itemIndividual.debitosMinutos > 0
                              ? `-${minutesToTimeString(itemIndividual.debitosMinutos)}`
                              : '00:00'
                          }
                          tom="text-red-400"
                        />
                        <Valor
                          rotulo="Saldo líquido oficial"
                          valor={minutesToSignedString(itemIndividual.saldoLiquidoMinutos)}
                          tom={
                            itemIndividual.saldoLiquidoMinutos < 0
                              ? 'text-red-400'
                              : 'text-emerald-400'
                          }
                          destaque
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D4AF37]/10 pt-2">
                        <span className="text-[11px] text-slate-400">
                          Dias pendentes de conferência:{' '}
                          <strong className="text-amber-200">
                            {itemIndividual.diasPendentes.length}
                          </strong>
                        </span>
                        {itemIndividual.diasPendentes.length > 0 && (
                          <span className="text-[11px] font-semibold text-amber-300">
                            Apuração provisória
                          </span>
                        )}
                      </div>

                      {itemIndividual.diasPendentes.length > 0 && (
                        <ul role="list" className="space-y-1">
                          {itemIndividual.diasPendentes.map((d) => (
                            <li
                              key={d.data}
                              className="rounded-lg border border-amber-500/20 bg-amber-950/20 px-2 py-1 text-[11px] text-amber-200/90"
                            >
                              {formatBRDate(d.data)} — {d.descricao}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Prévia "todos" — tabela compacta */}
                  {escopo === TODOS && itensSelecionados.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-[#D4AF37]/20 bg-[#070B11]">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#D4AF37]/20 bg-[#121824] font-semibold text-slate-300">
                              <th scope="col" className="px-2.5 py-2">
                                Colaborador
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-right">
                                Previsto
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-right">
                                Realizado
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-right">
                                Diferença bruta
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-right">
                                Créditos
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-right">
                                Débitos
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-right">
                                Saldo oficial
                              </th>
                              <th scope="col" className="px-2.5 py-2 text-center">
                                Pend.
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#D4AF37]/10">
                            {itensSelecionados.map((i) => (
                              <tr key={i.funcionarioId} className="hover:bg-[#151D2C]/60">
                                <td className="px-2.5 py-2 font-semibold text-amber-50">
                                  {i.nome}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-amber-100">
                                  {minutesToTimeString(i.previstoMinutos)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-amber-100">
                                  {minutesToTimeString(i.realizadoMinutos)}
                                </td>
                                <td
                                  className={`px-2.5 py-2 text-right font-mono font-bold ${
                                    i.diferencaBrutaMinutos < 0
                                      ? 'text-red-400'
                                      : 'text-emerald-400'
                                  }`}
                                >
                                  {minutesToSignedString(i.diferencaBrutaMinutos)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-emerald-400">
                                  {minutesToTimeString(i.creditosMinutos)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono text-red-400">
                                  {minutesToTimeString(i.debitosMinutos)}
                                </td>
                                <td
                                  className={`px-2.5 py-2 text-right font-mono font-bold ${
                                    i.saldoLiquidoMinutos < 0 ? 'text-red-400' : 'text-emerald-400'
                                  }`}
                                >
                                  {minutesToSignedString(i.saldoLiquidoMinutos)}
                                </td>
                                <td className="px-2.5 py-2 text-center">
                                  {i.diasPendentes.length > 0 ? (
                                    <span className="inline-flex items-center text-[10px] font-bold text-amber-300">
                                      <AlertTriangle
                                        className="mr-0.5 h-3 w-3"
                                        aria-hidden="true"
                                      />
                                      {i.diasPendentes.length}
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="border-t border-[#D4AF37]/10 px-2.5 py-1.5 text-[10px] text-slate-500">
                        Diferença bruta = realizado − previsto (antes de tolerâncias e abonos).
                        Saldo oficial = créditos − débitos apurados pelo motor.
                      </p>
                    </div>
                  )}

                  {/* Resultado da gravação por funcionário (escopo todos) */}
                  {resultados.length > 0 && (
                    <div className="rounded-xl border border-[#D4AF37]/20 bg-[#070B11] p-3">
                      <p className="mb-2 text-xs font-bold text-amber-100">Resultado da gravação</p>
                      <ul role="list" className="space-y-1">
                        {itensSelecionados.map((i, idx) => {
                          const est = resultados[idx]
                          if (!est) return null
                          return (
                            <li
                              key={i.funcionarioId}
                              className="flex items-center gap-2 text-[11px]"
                            >
                              {est.status === 'ok' ? (
                                <CheckCircle2
                                  className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                                  aria-hidden="true"
                                />
                              ) : (
                                <XCircle
                                  className="h-3.5 w-3.5 shrink-0 text-red-400"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="font-semibold text-amber-50">{i.nome}:</span>
                              <span
                                className={est.status === 'ok' ? 'text-slate-300' : 'text-red-300'}
                              >
                                {est.mensagem}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <DialogFooter className="flex-col gap-2 border-t border-[#D4AF37]/20 bg-[#070B11] p-4 shrink-0 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {resumoGravacao && (
              <p className="flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {resumoGravacao}
              </p>
            )}
            {erroGravacao && (
              <p
                className="flex items-start gap-1 text-[11px] font-semibold text-red-300"
                role="alert"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{erroGravacao}</span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {escopo !== TODOS && !competenciaFechada && previa && !gravando && (
              <label
                htmlFor="apuracao-confirma"
                className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] font-semibold text-amber-100"
              >
                <Checkbox
                  id="apuracao-confirma"
                  checked={confirma}
                  onCheckedChange={(v) => setConfirma(v === true)}
                  className="accent-[#D4AF37]"
                />
                Confirmo a apuração
              </label>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={gravando}
              onClick={() => onOpenChange(false)}
              className="border-[#D4AF37]/30 bg-transparent text-amber-200 hover:bg-[#151D2C] hover:text-[#D4AF37]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!podeConfirmar}
              onClick={handleConfirmar}
              className="h-9 bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-xs font-bold text-slate-950 hover:brightness-110"
            >
              {gravando ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Gravando...
                </>
              ) : (
                'Confirmar e gravar apuração'
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Rótulo + valor (HH:MM) dos cards da prévia individual. */
function Valor({
  rotulo,
  valor,
  tom,
  destaque,
}: {
  rotulo: string
  valor: string
  tom: string
  destaque?: boolean
}) {
  return (
    <div
      className={`rounded-lg border p-2.5 ${
        destaque ? 'border-[#D4AF37]/50 bg-[#7C3AED]/10' : 'border-[#D4AF37]/20 bg-[#0F1624]'
      }`}
    >
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{rotulo}</p>
      <p className={`font-mono text-sm font-extrabold ${tom}`}>{valor}</p>
    </div>
  )
}
