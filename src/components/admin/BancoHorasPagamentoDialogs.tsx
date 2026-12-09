import { useEffect, useMemo, useState } from 'react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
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
import { bancoHorasService } from '@/services/rh'
import { minutesToTimeString, minutesToSignedString } from '@/lib/calculoHoras'
import { AlertTriangle, Banknote, Loader2, Undo2 } from 'lucide-react'
import type {
  FuncionarioBancoHorasResumo,
  ExtratoItemBancoHoras,
} from '@/services/bancoHorasRelatorioService'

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

/** Converte "HH:MM" (ou "H:MM") em minutos; null quando inválido. */
export function parseHorasParaMinutos(valor: string): number | null {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(valor.trim())
  if (!m) return null
  const horas = parseInt(m[1], 10)
  const minutos = parseInt(m[2], 10)
  const total = horas * 60 + minutos
  return total > 0 ? total : null
}

interface RegistrarPagamentoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  funcionario: FuncionarioBancoHorasResumo | null
  mes: number
  ano: number
  onSuccess: () => void
}

/**
 * Item 8 — Diálogo "Registrar pagamento": confirmação de pagamento EFETIVO
 * de banco de horas em folha. Visível e utilizável apenas por admin.
 * O backend (hook /backend/v1/rh/banco-horas/pagamento) revalida tudo:
 * autorização, saldo disponível e idempotência.
 */
export function RegistrarPagamentoDialog({
  open,
  onOpenChange,
  funcionario,
  mes,
  ano,
  onSuccess,
}: RegistrarPagamentoDialogProps) {
  const [horasTexto, setHorasTexto] = useState('')
  const [competenciaMes, setCompetenciaMes] = useState(mes)
  const [competenciaAno, setCompetenciaAno] = useState(ano)
  const [dataConfirmacao, setDataConfirmacao] = useState('')
  const [referenciaHolerite, setReferenciaHolerite] = useState('')
  const [valorPago, setValorPago] = useState('')
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')

  const saldoDisponivel = funcionario?.saldoTotalMinutos ?? 0

  useEffect(() => {
    if (open) {
      setHorasTexto('')
      setCompetenciaMes(mes)
      setCompetenciaAno(ano)
      setDataConfirmacao('')
      setReferenciaHolerite('')
      setValorPago('')
      setMotivo('')
      setErro('')
    }
  }, [open, mes, ano])

  const minutosInformados = useMemo(() => parseHorasParaMinutos(horasTexto), [horasTexto])

  const validar = (): string => {
    if (!funcionario) return 'Selecione um colaborador.'
    if (minutosInformados === null) return 'Informe as horas pagas no formato HH:MM (ex.: 10:00).'
    if (saldoDisponivel <= 0)
      return 'Este colaborador não possui saldo positivo disponível para pagamento.'
    if (minutosInformados > saldoDisponivel)
      return `Pagamento maior que o saldo disponível (${minutesToTimeString(saldoDisponivel)}). Disponível: ${minutesToSignedString(saldoDisponivel)}.`
    if (!dataConfirmacao) return 'Informe a data da confirmação do pagamento em folha.'
    if (!motivo.trim()) return 'Informe o motivo do pagamento.'
    return ''
  }

  const handleSubmit = async () => {
    const erroValidacao = validar()
    if (erroValidacao) {
      setErro(erroValidacao)
      return
    }
    setEnviando(true)
    setErro('')
    try {
      // Idempotência: mesma combinação colaborador + data + minutos é recusada
      // pelo backend, impedindo dupla baixa por duplo clique/reenvio.
      const idempotencia = `pag-${funcionario!.funcionario.id}-${dataConfirmacao}-${minutosInformados}`
      await bancoHorasService.registrarPagamento({
        funcionario: funcionario!.funcionario.id,
        minutos: minutosInformados,
        data_confirmacao_folha: dataConfirmacao,
        referencia_holerite: referenciaHolerite.trim() || undefined,
        valor_pago: valorPago.trim() ? parseFloat(valorPago.replace(',', '.')) : undefined,
        motivo: motivo.trim(),
        idempotencia,
      })
      onSuccess()
      onOpenChange(false)
    } catch (err: any) {
      setErro(err?.response?.message || err?.message || 'Falha ao registrar o pagamento.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-[#0F1624] text-amber-50 border-[#D4AF37]/30">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-amber-50">
            <Banknote className="w-4 h-4 text-[#D4AF37]" />
            Registrar pagamento de banco de horas
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            Confirmação de pagamento <strong className="text-amber-100">efetivo em folha</strong>:{' '}
            {funcionario?.nome} • Saldo disponível:{' '}
            <strong className="text-emerald-400">{minutesToSignedString(saldoDisponivel)}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 py-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="pag-horas" className="text-xs text-amber-100">
                Horas pagas (HH:MM) *
              </Label>
              <Input
                id="pag-horas"
                placeholder="10:00"
                value={horasTexto}
                onChange={(e) => setHorasTexto(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                className="h-9 text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-50"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pag-valor" className="text-xs text-amber-100">
                Valor pago R$ (opcional)
              </Label>
              <Input
                id="pag-valor"
                placeholder="150,00"
                value={valorPago}
                onChange={(e) => setValorPago(e.target.value)}
                inputMode="decimal"
                autoComplete="off"
                className="h-9 text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label className="text-xs text-amber-100">Competência do pagamento *</Label>
              <div className="flex gap-2">
                <Select
                  value={String(competenciaMes)}
                  onValueChange={(v) => setCompetenciaMes(parseInt(v, 10))}
                >
                  <SelectTrigger className="h-9 text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-100">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[#0F1624] border-[#D4AF37]/30 text-amber-50">
                    {MESES.map((nome, idx) => (
                      <SelectItem key={idx + 1} value={String(idx + 1)}>
                        {nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={String(competenciaAno)}
                  onValueChange={(v) => setCompetenciaAno(parseInt(v, 10))}
                >
                  <SelectTrigger className="h-9 w-24 text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-100">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[#0F1624] border-[#D4AF37]/30 text-amber-50">
                    {[ano - 1, ano, ano + 1].map((a) => (
                      <SelectItem key={a} value={String(a)}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pag-data" className="text-xs text-amber-100">
                Confirmação em folha *
              </Label>
              <Input
                id="pag-data"
                type="date"
                value={dataConfirmacao}
                onChange={(e) => setDataConfirmacao(e.target.value)}
                autoComplete="off"
                className="h-9 text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-50"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pag-ref" className="text-xs text-amber-100">
              Referência do holerite / folha
            </Label>
            <Input
              id="pag-ref"
              placeholder="Ex.: Holerite 11/2026 · Folha complementar"
              value={referenciaHolerite}
              onChange={(e) => setReferenciaHolerite(e.target.value)}
              autoComplete="off"
              className="h-9 text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-50"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pag-motivo" className="text-xs text-amber-100">
              Motivo *
            </Label>
            <Textarea
              id="pag-motivo"
              placeholder="Ex.: Acordo individual — quitação de horas extras acumuladas"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={2}
              className="text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-50"
            />
          </div>

          {saldoDisponivel > 0 &&
            minutosInformados !== null &&
            minutosInformados <= saldoDisponivel && (
              <p className="text-[11px] text-slate-400">
                Saldo após o pagamento:{' '}
                <strong className="text-amber-200">
                  {minutesToSignedString(saldoDisponivel - minutosInformados)}
                </strong>
              </p>
            )}

          {erro && (
            <p className="text-[11px] font-semibold text-red-300 flex items-start gap-1.5 bg-red-950/50 border border-red-500/30 rounded-lg p-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {erro}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={enviando}
            className="border-[#D4AF37]/30 text-amber-200 hover:bg-[#151D2C]"
          >
            Cancelar
          </Button>
          <Button
            size="sm"
            onClick={handleSubmit}
            disabled={enviando}
            className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold hover:brightness-110"
          >
            {enviando ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Banknote className="w-3.5 h-3.5 mr-1.5" />
            )}
            Confirmar pagamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface EstornarPagamentoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  pagamento: (ExtratoItemBancoHoras & { bancoHorasId?: string }) | null
  funcionarioNome?: string
  onSuccess: () => void
}

/**
 * Item 8 — Estorno CONTROLADO de um pagamento confirmado: devolve o saldo,
 * marca o pagamento como estornado e preserva TODOS os registros (nada é
 * apagado). O backend grava o estorno e o log de auditoria.
 */
export function EstornarPagamentoDialog({
  open,
  onOpenChange,
  pagamento,
  funcionarioNome,
  onSuccess,
}: EstornarPagamentoDialogProps) {
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (open) {
      setMotivo('')
      setErro('')
    }
  }, [open])

  const handleSubmit = async () => {
    if (!pagamento?.bancoHorasId) {
      setErro('Registro de pagamento inválido para estorno.')
      return
    }
    if (!motivo.trim()) {
      setErro('Informe o motivo do estorno.')
      return
    }
    setEnviando(true)
    setErro('')
    try {
      await bancoHorasService.estornarPagamento({
        pagamento_id: pagamento.bancoHorasId,
        motivo: motivo.trim(),
      })
      onSuccess()
      onOpenChange(false)
    } catch (err: any) {
      setErro(err?.response?.message || err?.message || 'Falha ao estornar o pagamento.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-[#0F1624] text-amber-50 border-[#D4AF37]/30">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-amber-50">
            <Undo2 className="w-4 h-4 text-orange-400" />
            Estornar pagamento
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-400">
            {funcionarioNome ? `${funcionarioNome} • ` : ''}
            Devolve <strong className="text-amber-100">{pagamento?.horasFormatadas}</strong> ao
            saldo do banco de horas. O pagamento fica marcado como ESTORNADO e{' '}
            <strong className="text-amber-100">nenhum registro é apagado</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-1.5 py-1">
          <Label htmlFor="est-motivo" className="text-xs text-amber-100">
            Motivo do estorno *
          </Label>
          <Textarea
            id="est-motivo"
            placeholder="Ex.: Pagamento registrado em folha incorreta / competência equivocada"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={2}
            className="text-xs bg-[#070B11] border-[#D4AF37]/25 text-amber-50"
          />
          {erro && (
            <p className="text-[11px] font-semibold text-red-300 flex items-start gap-1.5 bg-red-950/50 border border-red-500/30 rounded-lg p-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {erro}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={enviando}
            className="border-[#D4AF37]/30 text-amber-200 hover:bg-[#151D2C]"
          >
            Cancelar
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={handleSubmit}
            disabled={enviando}
            className="font-bold"
          >
            {enviando ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Undo2 className="w-3.5 h-3.5 mr-1.5" />
            )}
            Confirmar estorno
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
