import React, { useEffect, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import {
  empresaService,
  usersService,
  jornadasService,
  feriadosService,
  type JornadaVinculosInfo,
} from '@/services/rh'
import type { Empresa, User, Jornada, Feriado, TipoFeriado } from '@/types/rh'
import { maskCNPJ, maskPhone, formatBRDate, toDateInputValue } from '@/lib/formatters'
import { DATA_INICIO_BANCO_HORAS_PADRAO } from '@/services/bancoHorasRelatorioService'
import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import {
  Building2,
  Users,
  Save,
  Upload,
  UserPlus,
  KeyRound,
  Trash2,
  Edit2,
  AlertCircle,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Eye,
  EyeOff,
  Clock,
  Plus,
  Info,
  Calendar,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Globe,
} from 'lucide-react'
import JornadaModal from '@/components/admin/JornadaModal'
import { ScrollableTabsBar } from '@/components/admin/ScrollableTabsBar'
import { Badge } from '@/components/ui/badge'
import { minutesToHoursText } from '@/lib/calculoHoras'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

export default function Configuracoes() {
  const { user: currentUser } = useAuth()
  const { toast } = useToast()

  const [activeTab, setActiveTab] = useState<'empresa' | 'usuarios' | 'jornadas' | 'feriados'>(
    'empresa',
  )
  const [jornadasList, setJornadasList] = useState<Jornada[]>([])
  const [jornadaModalOpen, setJornadaModalOpen] = useState(false)
  const [editingJornada, setEditingJornada] = useState<Jornada | null>(null)
  const [jornadaToDelete, setJornadaToDelete] = useState<Jornada | null>(null)
  const [deletingJornadaModal, setDeletingJornadaModal] = useState(false)
  const [deletingJornada, setDeletingJornada] = useState(false)
  const [checkingVinculos, setCheckingVinculos] = useState(false)
  const [vinculosInfo, setVinculosInfo] = useState<JornadaVinculosInfo | null>(null)
  const [reatribuirParaId, setReatribuirParaId] = useState<string>('')
  const [filtroJornadasAtivas, setFiltroJornadasAtivas] = useState<
    'todas' | 'ativas' | 'arquivadas'
  >('todas')

  // Empresa Form State
  const [empresa, setEmpresa] = useState<Empresa | null>(null)
  const [razaoSocial, setRazaoSocial] = useState('')
  const [nomeFantasia, setNomeFantasia] = useState('')
  const [cnpj, setCnpj] = useState('')
  const [endereco, setEndereco] = useState('')
  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [fusoHorario, setFusoHorario] = useState('America/Sao_Paulo')
  const [responsavelRh, setResponsavelRh] = useState('')
  // HOTFIX 07C.1 — data oficial de início do Banco de Horas (AAAA-MM-DD, default 01/10/2026)
  const [dataInicioBancoHoras, setDataInicioBancoHoras] = useState(DATA_INICIO_BANCO_HORAS_PADRAO)
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [savingEmpresa, setSavingEmpresa] = useState(false)

  // Usuários Admin State
  const [adminUsers, setAdminUsers] = useState<User[]>([])
  const [loadingUsers, setLoadingUsers] = useState(false)

  // User Modals
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [userName, setUserName] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [userPassword, setUserPassword] = useState('')
  const [userPasswordConfirm, setUserPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [userError, setUserError] = useState('')
  const [savingUser, setSavingUser] = useState(false)

  // Delete User Modal
  const [deleteUserModal, setDeleteUserModal] = useState(false)
  const [userToDelete, setUserToDelete] = useState<User | null>(null)
  const [deletingUser, setDeletingUser] = useState(false)

  // Feriados State
  const [anoFeriados, setAnoFeriados] = useState<number>(new Date().getFullYear())
  const [feriadosList, setFeriadosList] = useState<Feriado[]>([])
  const [loadingFeriados, setLoadingFeriados] = useState(false)
  const [feriadoModalOpen, setFeriadoModalOpen] = useState(false)
  const [editingFeriado, setEditingFeriado] = useState<Feriado | null>(null)
  const [feriadoDataInput, setFeriadoDataInput] = useState('') // DD/MM/AAAA ou YYYY-MM-DD
  const [feriadoNome, setFeriadoNome] = useState('')
  const [feriadoTipo, setFeriadoTipo] = useState<TipoFeriado>('nacional')
  const [feriadoRecorrente, setFeriadoRecorrente] = useState(true)
  const [feriadoAtivo, setFeriadoAtivo] = useState(true)
  const [savingFeriado, setSavingFeriado] = useState(false)
  const [deleteFeriadoModal, setDeleteFeriadoModal] = useState(false)
  const [feriadoToDelete, setFeriadoToDelete] = useState<Feriado | null>(null)
  const [deletingFeriado, setDeletingFeriado] = useState(false)
  const [carregandoNacionais, setCarregandoNacionais] = useState(false)

  const loadEmpresa = async () => {
    try {
      const emp = await empresaService.get()
      if (emp) {
        setEmpresa(emp)
        setRazaoSocial(emp.razao_social || '')
        setNomeFantasia(emp.nome_fantasia || '')
        setCnpj(maskCNPJ(emp.cnpj || ''))
        setEndereco(emp.endereco || '')
        setTelefone(maskPhone(emp.telefone || ''))
        setEmail(emp.email || '')
        setFusoHorario(emp.fuso_horario || 'America/Sao_Paulo')
        setResponsavelRh(emp.responsavel_rh || '')
        setDataInicioBancoHoras(emp.data_inicio_banco_horas || DATA_INICIO_BANCO_HORAS_PADRAO)
        if (emp.logotipo) {
          setLogoPreview(pb.files.getURL(emp, emp.logotipo))
        }
      }
    } catch (err) {
      console.error('Erro ao carregar dados da empresa:', err)
    }
  }

  const loadUsers = async () => {
    setLoadingUsers(true)
    try {
      const admins = await usersService.listAdmins()
      setAdminUsers(admins)
    } catch (err) {
      console.error('Erro ao carregar usuários admin:', err)
    } finally {
      setLoadingUsers(false)
    }
  }

  const loadJornadas = async () => {
    try {
      const list = await jornadasService.list(false)
      setJornadasList(list)
    } catch (err) {
      console.error('Erro ao carregar jornadas:', err)
    }
  }

  const handleOpenDeleteJornada = async (j: Jornada) => {
    setJornadaToDelete(j)
    setReatribuirParaId('')
    setCheckingVinculos(true)
    setDeletingJornadaModal(true)
    try {
      const info = await jornadasService.checkVinculos(j.id)
      setVinculosInfo(info)
      // Se houver colaboradores vinculados, pré-selecionar uma alternativa diferente
      const outra = jornadasList.find((item) => item.id !== j.id && item.ativo !== false)
      if (outra) {
        setReatribuirParaId(outra.id)
      }
    } catch (err) {
      console.error('Erro ao checar vínculos da jornada:', err)
      setVinculosInfo({ funcionariosAtivos: [], historicoCount: 0 })
    } finally {
      setCheckingVinculos(false)
    }
  }

  const handleArquivarJornada = async (j: Jornada) => {
    try {
      await jornadasService.arquivar(j.id)
      toast({
        title: 'Jornada arquivada.',
        description: 'A jornada foi desativada e não aparecerá nas opções de seleção.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      if (deletingJornadaModal) {
        setDeletingJornadaModal(false)
      }
      loadJornadas()
    } catch (err: any) {
      toast({
        title: 'Erro ao arquivar jornada',
        description: err?.message,
        variant: 'destructive',
      })
    }
  }

  const handleDesarquivarJornada = async (j: Jornada) => {
    try {
      await jornadasService.desarquivar(j.id)
      toast({
        title: 'Jornada reativada.',
        description: 'A jornada voltou a ficar ativa para novas atribuições.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      loadJornadas()
    } catch (err: any) {
      toast({
        title: 'Erro ao reativar jornada',
        description: err?.message,
        variant: 'destructive',
      })
    }
  }

  useEffect(() => {
    loadEmpresa()
    loadUsers()
    loadJornadas()
    loadFeriados(anoFeriados)
  }, [])

  const loadFeriados = async (ano: number) => {
    setLoadingFeriados(true)
    try {
      const list = await feriadosService.listByAno(ano, false)
      setFeriadosList(list)
    } catch (err) {
      console.error('Erro ao carregar feriados:', err)
    } finally {
      setLoadingFeriados(false)
    }
  }

  const handleMudarAnoFeriados = (novoAno: number) => {
    setAnoFeriados(novoAno)
    loadFeriados(novoAno)
  }

  const handleOpenNewFeriado = () => {
    setEditingFeriado(null)
    setFeriadoDataInput(`${anoFeriados}-01-01`)
    setFeriadoNome('')
    setFeriadoTipo('nacional')
    setFeriadoRecorrente(true)
    setFeriadoAtivo(true)
    setFeriadoModalOpen(true)
  }

  const handleOpenEditFeriado = (f: Feriado) => {
    setEditingFeriado(f)
    const rawData = f.data ? f.data.slice(0, 10) : ''
    setFeriadoDataInput(rawData)
    setFeriadoNome(f.nome)
    setFeriadoTipo(f.tipo || 'nacional')
    setFeriadoRecorrente(Boolean(f.recorrente))
    setFeriadoAtivo(f.ativo !== false)
    setFeriadoModalOpen(true)
  }

  const handleSaveFeriado = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!feriadoNome.trim() || !feriadoDataInput) return

    setSavingFeriado(true)
    try {
      if (editingFeriado) {
        await feriadosService.update(editingFeriado.id, {
          data: feriadoDataInput,
          nome: feriadoNome.trim(),
          tipo: feriadoTipo,
          recorrente: feriadoRecorrente,
          ativo: feriadoAtivo,
        })
        toast({
          title: 'Feriado atualizado.',
          className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        })
      } else {
        await feriadosService.create({
          data: feriadoDataInput,
          nome: feriadoNome.trim(),
          tipo: feriadoTipo,
          recorrente: feriadoRecorrente,
          ativo: feriadoAtivo,
        })
        toast({
          title: 'Feriado cadastrado.',
          className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        })
      }
      setFeriadoModalOpen(false)
      loadFeriados(anoFeriados)
    } catch (err: any) {
      toast({
        title: 'Erro ao salvar feriado',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setSavingFeriado(false)
    }
  }

  const handleDeleteFeriado = async () => {
    if (!feriadoToDelete) return
    setDeletingFeriado(true)
    try {
      await feriadosService.delete(feriadoToDelete.id)
      toast({
        title: 'Feriado excluído com sucesso.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      setDeleteFeriadoModal(false)
      setFeriadoToDelete(null)
      loadFeriados(anoFeriados)
    } catch (err: any) {
      toast({
        title: 'Erro ao excluir feriado',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setDeletingFeriado(false)
    }
  }

  const handleCarregarNacionaisDoAno = async () => {
    setCarregandoNacionais(true)
    try {
      const res = await feriadosService.popularFeriadosNacionaisAno(anoFeriados)
      toast({
        title: 'Feriados nacionais verificados',
        description: `${res.inseridos} novo(s) feriado(s) cadastrado(s), ${res.existentes} já existente(s) ou recorrente(s).`,
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      loadFeriados(anoFeriados)
    } catch (err: any) {
      toast({
        title: 'Erro ao carregar feriados nacionais',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setCarregandoNacionais(false)
    }
  }

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        toast({
          title: 'Arquivo muito grande',
          description: 'O logotipo deve ter no máximo 2MB.',
          variant: 'destructive',
        })
        return
      }
      setLogoFile(file)
      setLogoPreview(URL.createObjectURL(file))
    }
  }

  const handleSaveEmpresa = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!empresa) return

    setSavingEmpresa(true)
    try {
      const formData = new FormData()
      formData.append('razao_social', razaoSocial.trim())
      formData.append('nome_fantasia', nomeFantasia.trim())
      formData.append('cnpj', cnpj.trim())
      formData.append('endereco', endereco.trim())
      formData.append('telefone', telefone.trim())
      formData.append('email', email.trim())
      formData.append('fuso_horario', fusoHorario)
      formData.append('responsavel_rh', responsavelRh.trim())
      formData.append(
        'data_inicio_banco_horas',
        dataInicioBancoHoras || DATA_INICIO_BANCO_HORAS_PADRAO,
      )
      if (logoFile) {
        formData.append('logotipo', logoFile)
      }

      await empresaService.update(empresa.id, formData)
      toast({
        title: 'Dados da empresa salvos.',
        description: 'As configurações da empresa foram atualizadas com sucesso.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      loadEmpresa()
    } catch (err: any) {
      console.error('Erro ao atualizar empresa:', err)
      toast({
        title: 'Erro ao salvar empresa',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setSavingEmpresa(false)
    }
  }

  const handleOpenNewUser = () => {
    setEditingUser(null)
    setUserName('')
    setUserEmail('')
    setUserPassword('')
    setUserPasswordConfirm('')
    setUserError('')
    setUserModalOpen(true)
  }

  const handleOpenEditUser = (u: User) => {
    setEditingUser(u)
    setUserName(u.name || u.nome || '')
    setUserEmail(u.email || '')
    setUserPassword('')
    setUserPasswordConfirm('')
    setUserError('')
    setUserModalOpen(true)
  }

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault()
    setUserError('')

    if (!userName.trim()) {
      setUserError('O nome é obrigatório.')
      return
    }

    if (!userEmail.trim()) {
      setUserError('O e-mail é obrigatório.')
      return
    }

    if (!editingUser) {
      if (!userPassword || userPassword.length < 8) {
        setUserError('A senha deve ter no mínimo 8 caracteres.')
        return
      }
      if (userPassword !== userPasswordConfirm) {
        setUserError('As senhas digitadas não conferem.')
        return
      }
    }

    setSavingUser(true)
    try {
      if (editingUser) {
        await usersService.updateAdmin(editingUser.id, {
          name: userName.trim(),
          nome: userName.trim(),
        })
        toast({
          title: 'Usuário atualizado.',
          className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        })
      } else {
        await usersService.createAdmin({
          name: userName.trim(),
          email: userEmail.trim(),
          password: userPassword,
          passwordConfirm: userPasswordConfirm,
        })
        toast({
          title: 'Usuário cadastrado com sucesso.',
          className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        })
      }
      setUserModalOpen(false)
      loadUsers()
    } catch (err: any) {
      setUserError(err?.message || 'Erro ao persistir usuário.')
    } finally {
      setSavingUser(false)
    }
  }

  const handleResetPassword = async (u: User) => {
    try {
      await usersService.requestPasswordReset(u.email)
      toast({
        title: 'Link de redefinição enviado.',
        description: `Enviamos um link para o e-mail ${u.email}.`,
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao enviar redefinição',
        description: err?.message,
        variant: 'destructive',
      })
    }
  }

  const handleDeleteUser = async () => {
    if (!userToDelete) return
    setDeletingUser(true)
    try {
      await usersService.delete(userToDelete.id)
      toast({
        title: 'Usuário excluído.',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      })
      setDeleteUserModal(false)
      setUserToDelete(null)
      loadUsers()
    } catch (err: any) {
      toast({
        title: 'Erro ao excluir usuário',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setDeletingUser(false)
    }
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Page Title Card */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 shadow-xs">
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Configurações</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Parâmetros institucionais da empresa e credenciais de acesso administrativo
        </p>
      </div>

      {/* Tabs Container */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
        {/* Navigation Tabs Bar compacta em linha única */}
        <ScrollableTabsBar
          activeTab={activeTab}
          onTabChange={(tab) =>
            setActiveTab(tab as 'empresa' | 'jornadas' | 'feriados' | 'usuarios')
          }
          tabs={[
            {
              id: 'empresa',
              label: 'Dados da Empresa',
              icon: <Building2 className="w-4 h-4" />,
            },
            {
              id: 'jornadas',
              label: 'Jornadas de Trabalho',
              icon: <Clock className="w-4 h-4" />,
            },
            {
              id: 'feriados',
              label: 'Feriados',
              icon: <Calendar className="w-4 h-4" />,
            },
            {
              id: 'usuarios',
              label: 'Acessos Administrativos',
              icon: <Users className="w-4 h-4" />,
            },
          ]}
        />

        {/* TAB 1: EMPRESA */}
        {activeTab === 'empresa' && (
          <form onSubmit={handleSaveEmpresa} className="p-6 space-y-6">
            {/* Logo Upload Section */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-700">
                Logotipo da Empresa (JPG/PNG máx 2MB)
              </Label>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden">
                  {logoPreview ? (
                    <img
                      src={logoPreview}
                      alt="Logo"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <Building2 className="w-8 h-8 text-slate-300" />
                  )}
                </div>
                <div>
                  <input
                    type="file"
                    id="logoUpload"
                    accept="image/png,image/jpeg"
                    onChange={handleLogoChange}
                    className="hidden"
                  />
                  <label htmlFor="logoUpload">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      asChild
                      className="h-8 text-xs border-slate-200 cursor-pointer"
                    >
                      <span>
                        <Upload className="w-3.5 h-3.5 mr-1 text-slate-500" />
                        {logoPreview ? 'Alterar logotipo' : 'Enviar logotipo'}
                      </span>
                    </Button>
                  </label>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Exibido na barra lateral e relatórios
                  </p>
                </div>
              </div>
            </div>

            {/* Razão Social e Nome Fantasia */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="razaoSocial" className="text-xs font-semibold text-slate-700">
                  Razão Social
                </Label>
                <Input
                  id="razaoSocial"
                  placeholder="Ex: Minha Empresa LTDA"
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  className="h-10 text-xs sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nomeFantasia" className="text-xs font-semibold text-slate-700">
                  Nome Fantasia
                </Label>
                <Input
                  id="nomeFantasia"
                  placeholder="Ex: Minha Empresa"
                  value={nomeFantasia}
                  onChange={(e) => setNomeFantasia(e.target.value)}
                  className="h-10 text-xs sm:text-sm"
                />
              </div>
            </div>

            {/* CNPJ, Telefone, E-mail */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="cnpj" className="text-xs font-semibold text-slate-700">
                  CNPJ
                </Label>
                <Input
                  id="cnpj"
                  placeholder="00.000.000/0000-00"
                  value={cnpj}
                  onChange={(e) => setCnpj(maskCNPJ(e.target.value))}
                  className="h-10 text-xs sm:text-sm font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="telefone" className="text-xs font-semibold text-slate-700">
                  Telefone de Contato
                </Label>
                <Input
                  id="telefone"
                  placeholder="(00) 0000-0000"
                  value={telefone}
                  onChange={(e) => setTelefone(maskPhone(e.target.value))}
                  className="h-10 text-xs sm:text-sm font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold text-slate-700">
                  E-mail Institucional
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="contato@empresa.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-10 text-xs sm:text-sm"
                />
              </div>
            </div>

            {/* Endereço */}
            <div className="space-y-1.5">
              <Label htmlFor="endereco" className="text-xs font-semibold text-slate-700">
                Endereço Completo
              </Label>
              <Input
                id="endereco"
                placeholder="Avenida Paulista, 1000 - Bela Vista, São Paulo - SP"
                value={endereco}
                onChange={(e) => setEndereco(e.target.value)}
                className="h-10 text-xs sm:text-sm"
              />
            </div>

            {/* Fuso Horário e Responsável RH */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Fuso Horário do Sistema
                </Label>
                <Select value={fusoHorario} onValueChange={(val) => setFusoHorario(val)}>
                  <SelectTrigger className="h-10 text-xs sm:text-sm border-slate-200">
                    <SelectValue placeholder="Selecione o fuso" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="America/Sao_Paulo">Brasília / São Paulo (GMT-3)</SelectItem>
                    <SelectItem value="America/Manaus">Manaus (GMT-4)</SelectItem>
                    <SelectItem value="America/Cuiaba">Cuiabá (GMT-4)</SelectItem>
                    <SelectItem value="America/Belem">Belém (GMT-3)</SelectItem>
                    <SelectItem value="America/Fortaleza">Fortaleza (GMT-3)</SelectItem>
                    <SelectItem value="America/Rio_Branco">Rio Branco (GMT-5)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="responsavelRh" className="text-xs font-semibold text-slate-700">
                  Responsável pelo RH
                </Label>
                <Input
                  id="responsavelRh"
                  placeholder="Ex: Gestor de Recursos Humanos"
                  value={responsavelRh}
                  onChange={(e) => setResponsavelRh(e.target.value)}
                  className="h-10 text-xs sm:text-sm"
                />
              </div>
            </div>

            {/* HOTFIX 07C.1 — Data oficial de início do Banco de Horas */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label
                  htmlFor="dataInicioBancoHoras"
                  className="text-xs font-semibold text-slate-700"
                >
                  Data oficial de início do Banco de Horas
                </Label>
                <Input
                  id="dataInicioBancoHoras"
                  type="date"
                  value={toDateInputValue(dataInicioBancoHoras)}
                  onChange={(e) =>
                    setDataInicioBancoHoras(e.target.value || DATA_INICIO_BANCO_HORAS_PADRAO)
                  }
                  className="h-10 text-xs sm:text-sm"
                />
                <p className="text-[11px] text-slate-400">
                  A apuração automática do Banco de Horas considera apenas dias a partir desta data.
                  Dias anteriores são "sem controle" (sem débito nem crédito). Padrão: 01/10/2026.
                </p>
              </div>
            </div>

            {/* Submit Button */}
            <div className="pt-4 flex justify-end">
              <Button
                type="submit"
                disabled={savingEmpresa}
                className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold text-xs sm:text-sm h-10 px-5 shadow-sm border-0 hover:brightness-110"
              >
                <Save className="w-4 h-4 mr-2" />
                {savingEmpresa ? 'Salvando...' : 'Salvar Alterações'}
              </Button>
            </div>
          </form>
        )}

        {/* TAB 3: JORNADAS DE TRABALHO */}
        {activeTab === 'jornadas' && (
          <div className="p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Jornadas e Escalas Cadastradas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Modelos de jornadas flexíveis, com suporte a turnos noturnos, escalas e controle
                  de arquivamento seguro
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* Filtro ativas / todas */}
                <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
                  <button
                    type="button"
                    onClick={() => setFiltroJornadasAtivas('todas')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      filtroJornadasAtivas === 'todas'
                        ? 'bg-white shadow-xs text-slate-900 font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todas ({jornadasList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltroJornadasAtivas('ativas')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      filtroJornadasAtivas === 'ativas'
                        ? 'bg-white shadow-xs text-slate-900 font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Ativas ({jornadasList.filter((j) => j.ativo !== false).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltroJornadasAtivas('arquivadas')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      filtroJornadasAtivas === 'arquivadas'
                        ? 'bg-white shadow-xs text-slate-900 font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Arquivadas ({jornadasList.filter((j) => j.ativo === false).length})
                  </button>
                </div>

                <Button
                  onClick={() => {
                    setEditingJornada(null)
                    setJornadaModalOpen(true)
                  }}
                  className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold text-xs sm:text-sm h-9 px-3.5 shadow-sm border-0 hover:brightness-110"
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                  Nova Jornada
                </Button>
              </div>
            </div>

            {(() => {
              const filtradas = jornadasList.filter((j) => {
                if (filtroJornadasAtivas === 'ativas') return j.ativo !== false
                if (filtroJornadasAtivas === 'arquivadas') return j.ativo === false
                return true
              })

              if (filtradas.length === 0) {
                return (
                  <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50">
                    <Clock className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">
                      Nenhuma jornada encontrada
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {filtroJornadasAtivas === 'arquivadas'
                        ? 'Não há jornadas arquivadas no momento.'
                        : 'Cadastre jornadas para associar aos colaboradores da empresa.'}
                    </p>
                  </div>
                )
              }

              return (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold text-xs">
                        <th className="py-3 px-4">Nome da Jornada</th>
                        <th className="py-3 px-4">Horários Previstos</th>
                        <th className="py-3 px-4">Dias de Trabalho</th>
                        <th className="py-3 px-4">Carga Diária</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filtradas.map((j) => {
                        const isArquivada = j.ativo === false
                        return (
                          <tr
                            key={j.id}
                            className={`hover:bg-slate-50/80 transition-colors ${
                              isArquivada ? 'opacity-70 bg-slate-50/40' : ''
                            }`}
                          >
                            <td className="py-3 px-4">
                              <p className="font-semibold text-slate-900">{j.nome}</p>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {j.atravessa_meia_noite && (
                                  <span className="text-[10px] bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-full font-medium">
                                    Turno Noturno
                                  </span>
                                )}
                                {j.tipo_escala && j.tipo_escala !== 'semanal_fixa' && (
                                  <span className="text-[10px] bg-amber-50 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-medium capitalize">
                                    {j.tipo_escala.replace('_', ' ')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-slate-700 font-mono text-xs">
                              {j.grade_semanal && Object.keys(j.grade_semanal).length > 0 ? (
                                <div>
                                  <span className="text-amber-900 font-bold bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded text-[10px]">
                                    Grade Semanal Flexível
                                  </span>
                                  <span className="text-slate-500 block text-[11px] mt-0.5">
                                    Horários por dia da semana
                                  </span>
                                </div>
                              ) : (
                                <>
                                  {j.hora_entrada || '--:--'} às {j.hora_saida || '--:--'}
                                  {j.hora_inicio_intervalo && j.hora_retorno_intervalo && (
                                    <span className="text-slate-400 block text-[11px]">
                                      Int: {j.hora_inicio_intervalo} - {j.hora_retorno_intervalo}
                                    </span>
                                  )}
                                </>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-600 text-xs">
                              <div className="flex items-center gap-1 flex-wrap">
                                {(j.dias_trabalho || []).map((d) => (
                                  <span
                                    key={d}
                                    className="bg-slate-100 text-slate-700 font-semibold uppercase text-[10px] px-1.5 py-0.5 rounded"
                                  >
                                    {d}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono font-semibold text-slate-800 text-xs">
                              {minutesToHoursText(j.duracao_jornada_min || 0)}
                            </td>
                            <td className="py-3 px-4">
                              {isArquivada ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-slate-100 text-slate-600 border-slate-300"
                                >
                                  Arquivada
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200"
                                >
                                  Ativa
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {isArquivada ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleDesarquivarJornada(j)}
                                    title="Reativar Jornada"
                                    className="h-8 px-2 text-xs border-slate-200 text-emerald-700 hover:bg-emerald-50"
                                  >
                                    <ArchiveRestore className="w-3.5 h-3.5 mr-1" />
                                    Reativar
                                  </Button>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleArquivarJornada(j)}
                                    title="Arquivar / Desativar Jornada"
                                    className="h-8 w-8 p-0 border-slate-200 text-slate-600 hover:text-amber-700"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                  </Button>
                                )}

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setEditingJornada(j)
                                    setJornadaModalOpen(true)
                                  }}
                                  title="Editar"
                                  className="h-8 w-8 p-0 border-slate-200 text-slate-600 hover:text-[#D4AF37]"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </Button>

                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleOpenDeleteJornada(j)}
                                  title="Excluir"
                                  className="h-8 w-8 p-0 border-slate-200 text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            })()}
          </div>
        )}

        {/* TAB 3: FERIADOS */}
        {activeTab === 'feriados' && (
          <div className="p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-[#D4AF37]" />
                  Cadastro de Feriados
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Feriados nacionais, estaduais e municipais que dispensam o registro de ponto e
                  isentam ocorrência de falta
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Navegador de Ano */}
                <div className="flex items-center bg-slate-100 rounded-lg p-1 border border-slate-200">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleMudarAnoFeriados(anoFeriados - 1)}
                    className="h-7 w-7 p-0 text-slate-600 hover:text-slate-900"
                    title="Ano Anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <span className="font-bold text-xs px-3 text-slate-800">Ano {anoFeriados}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleMudarAnoFeriados(anoFeriados + 1)}
                    className="h-7 w-7 p-0 text-slate-600 hover:text-slate-900"
                    title="Próximo Ano"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>

                {/* Botão Carregar Feriados Nacionais */}
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCarregarNacionaisDoAno}
                  disabled={carregandoNacionais}
                  className="border-[#D4AF37]/50 text-amber-900 bg-amber-50/50 hover:bg-amber-100 text-xs h-9"
                  title="Garante que todos os feriados nacionais fixos estejam cadastrados"
                >
                  <Sparkles className="w-3.5 h-3.5 mr-1.5 text-[#D4AF37]" />
                  {carregandoNacionais
                    ? 'Carregando...'
                    : `Carregar feriados nacionais de ${anoFeriados}`}
                </Button>

                {/* Botão Novo Feriado */}
                <Button
                  type="button"
                  onClick={handleOpenNewFeriado}
                  className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold text-xs sm:text-sm h-9 px-3.5 shadow-sm border-0 hover:brightness-110"
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                  Novo Feriado
                </Button>
              </div>
            </div>

            {/* Caixa Informativa sobre Feriados Móveis */}
            <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-xl flex items-start gap-3 text-xs text-amber-950">
              <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-900">
                  Importante: Regra de Feriados Móveis vs. Recorrentes
                </p>
                <p className="text-amber-800">
                  Feriados com data fixa (ex: 01/01 Confraternização, 21/04 Tiradentes, 01/05 Dia do
                  Trabalho, 07/09 Independência, 12/10 Aparecida, 02/11 Finados, 15/11 República,
                  20/11 Consciência Negra, 25/12 Natal) ficam cadastrados como{' '}
                  <strong>recorrentes</strong> e valem para qualquer ano.
                </p>
                <p className="text-amber-800 font-semibold">
                  Feriados móveis (Carnaval, Sexta-feira Santa, Corpus Christi) variam a cada ano e
                  devem ser cadastrados a cada ano manualmente pelo gestor (sem a opção recorrente).
                </p>
              </div>
            </div>

            {/* Tabela de Feriados */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              {loadingFeriados ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  <div className="w-6 h-6 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                  Carregando feriados de {anoFeriados}...
                </div>
              ) : feriadosList.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 space-y-3">
                  <Calendar className="w-10 h-10 text-slate-300 mx-auto" />
                  <p>Nenhum feriado cadastrado para o ano {anoFeriados}.</p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCarregarNacionaisDoAno}
                    className="border-amber-300 text-amber-900 text-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5 mr-1.5 text-[#D4AF37]" />
                    Carregar Feriados Nacionais do Ano
                  </Button>
                </div>
              ) : (
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold text-xs">
                      <th className="py-3 px-4">Data</th>
                      <th className="py-3 px-4">Nome do Feriado</th>
                      <th className="py-3 px-4">Tipo</th>
                      <th className="py-3 px-4">Recorrência</th>
                      <th className="py-3 px-4">Situação</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {feriadosList.map((f) => {
                      const dataStr = f.data ? f.data.slice(0, 10) : ''
                      return (
                        <tr key={f.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900">
                            {formatBRDate(dataStr)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900">{f.nome}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                                f.tipo === 'nacional'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : f.tipo === 'estadual'
                                    ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                    : f.tipo === 'municipal'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {f.tipo}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            {f.recorrente ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                <Sparkles className="w-3 h-3 text-emerald-600" />
                                Todo ano (fixo)
                              </span>
                            ) : (
                              <span className="text-slate-500 text-xs">Específico deste ano</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {f.ativo !== false ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Ativo
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                Inativo
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenEditFeriado(f)}
                                title="Editar Feriado"
                                className="h-8 w-8 p-0 border-slate-200 text-slate-600 hover:text-[#D4AF37]"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setFeriadoToDelete(f)
                                  setDeleteFeriadoModal(true)
                                }}
                                title="Excluir Feriado"
                                className="h-8 w-8 p-0 border-slate-200 text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: USUÁRIOS ADMINISTRATIVOS */}
        {activeTab === 'usuarios' && (
          <div className="p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Administradores do Sistema</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Usuários com privilégio de acesso total ao painel administrativo
                </p>
              </div>
              <Button
                onClick={handleOpenNewUser}
                className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold text-xs sm:text-sm h-9 px-3.5 shadow-sm border-0 hover:brightness-110"
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" />
                Novo Usuário
              </Button>{' '}
            </div>

            {/* Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold text-xs">
                    <th className="py-3 px-4">Nome</th>
                    <th className="py-3 px-4">E-mail</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminUsers.map((u) => {
                    const isCurrent = currentUser?.id === u.id
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {u.name || u.nome}
                          {isCurrent && (
                            <span className="ml-2 text-[10px] font-bold bg-[#D4AF37]/20 text-amber-900 border border-[#D4AF37]/40 px-2 py-0.5 rounded-full">
                              Você
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 font-mono">{u.email}</td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Ativo
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Reset Password */}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleResetPassword(u)}
                              title="Redefinir Senha"
                              className="h-8 w-8 p-0 border-slate-200 text-slate-600 hover:text-[#D4AF37]"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </Button>

                            {/* Edit */}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenEditUser(u)}
                              title="Editar"
                              className="h-8 w-8 p-0 border-slate-200 text-slate-600 hover:text-[#D4AF37]"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>

                            {/* Delete (disabled for self) */}
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isCurrent}
                              onClick={() => {
                                setUserToDelete(u)
                                setDeleteUserModal(true)
                              }}
                              title={
                                isCurrent ? 'Não é possível excluir o próprio usuário' : 'Excluir'
                              }
                              className="h-8 w-8 p-0 border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Jornada Modal (Criar / Editar) */}
      <JornadaModal
        open={jornadaModalOpen}
        onOpenChange={setJornadaModalOpen}
        jornada={editingJornada}
        onSave={async (data) => {
          if (editingJornada) {
            await jornadasService.update(editingJornada.id, data)
            toast({
              title: 'Jornada atualizada.',
              className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
            })
          } else {
            await jornadasService.create(data)
            toast({
              title: 'Jornada criada com sucesso.',
              className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
            })
          }
          loadJornadas()
        }}
      />

      {/* Modal Excluir / Desativar Jornada com Verificação de Vínculos */}
      <Dialog open={deletingJornadaModal} onOpenChange={setDeletingJornadaModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="w-10 h-10 rounded-full bg-amber-100 border border-amber-300 text-amber-900 flex items-center justify-center mb-1">
              <AlertTriangle className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <DialogTitle>Gerenciar Exclusão de Jornada</DialogTitle>
            <DialogDescription>
              A jornada <strong>{jornadaToDelete?.nome}</strong> está sendo verificada quanto a
              vínculos contratuais e históricos.
            </DialogDescription>
          </DialogHeader>

          {checkingVinculos ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2">
              <div className="w-6 h-6 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-slate-500">
                Verificando vínculos com colaboradores e histórico...
              </p>
            </div>
          ) : (
            <div className="space-y-4 pt-1">
              {vinculosInfo && vinculosInfo.funcionariosAtivos.length > 0 ? (
                /* Há colaboradores com esta jornada atribuída */
                <div className="space-y-3">
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-2">
                    <p className="font-semibold flex items-center gap-1.5 text-amber-900">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      Esta jornada está atribuída a {vinculosInfo.funcionariosAtivos.length}{' '}
                      colaborador(es) atualmente:
                    </p>
                    <ul className="list-disc pl-5 space-y-0.5 text-slate-700 font-medium">
                      {vinculosInfo.funcionariosAtivos.map((f) => (
                        <li key={f.id}>
                          {f.nome} (Matrícula: {f.matricula})
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-amber-800 pt-1">
                      Para excluir fisicamente ou não utilizar mais, escolha uma das opções seguras
                      abaixo:
                    </p>
                  </div>

                  {/* Opção 1: Reatribuir e Excluir */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <span className="text-xs font-bold text-slate-900 block">
                      Opção A: Reatribuir colaboradores e Excluir
                    </span>
                    <p className="text-[11px] text-slate-600">
                      Mova os colaboradores ativos para outra jornada válida e remova esta jornada
                      do catálogo.
                    </p>
                    <div className="space-y-1 pt-1">
                      <Label className="text-[11px] font-semibold text-slate-700">
                        Nova jornada para os colaboradores:
                      </Label>
                      <Select value={reatribuirParaId} onValueChange={setReatribuirParaId}>
                        <SelectTrigger className="h-9 text-xs bg-white">
                          <SelectValue placeholder="Selecione a nova jornada de destino" />
                        </SelectTrigger>
                        <SelectContent>
                          {jornadasList
                            .filter((j) => j.id !== jornadaToDelete?.id && j.ativo !== false)
                            .map((j) => (
                              <SelectItem key={j.id} value={j.id}>
                                {j.nome} ({j.hora_entrada} - {j.hora_saida})
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Opção 2: Arquivar / Desativar */}
                  <div className="p-3.5 bg-purple-50/50 border border-purple-200 rounded-xl space-y-1.5">
                    <span className="text-xs font-bold text-purple-950 block">
                      Opção B: Apenas Arquivar / Desativar (Recomendado pela CLT)
                    </span>
                    <p className="text-[11px] text-slate-600">
                      A jornada deixa de aparecer para novas seleções e formulários, mas o histórico
                      de marcações passadas e espelhos continua 100% íntegro.
                    </p>
                  </div>
                </div>
              ) : (
                /* Não há colaboradores ativos vinculados */
                <div className="space-y-3">
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Info className="w-4 h-4 text-emerald-600 shrink-0" />
                      Nenhum colaborador ativo está utilizando esta jornada no momento.
                    </p>
                    {vinculosInfo && vinculosInfo.historicoCount > 0 && (
                      <p className="text-[11px] text-slate-600 pt-1">
                        Existem {vinculosInfo.historicoCount} registro(s) no histórico de vigências
                        passadas associados. A exclusão desvinculará com segurança essas vigências
                        antigas sem corromper o cálculo.
                      </p>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    Confirma a exclusão definitiva desta jornada ou prefere apenas arquivá-la?
                  </p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex-col sm:flex-row gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={deletingJornada}
              onClick={() => setDeletingJornadaModal(false)}
            >
              Cancelar
            </Button>

            {/* Botão Arquivar */}
            {jornadaToDelete && (
              <Button
                type="button"
                variant="outline"
                disabled={deletingJornada || checkingVinculos}
                onClick={() => handleArquivarJornada(jornadaToDelete)}
                className="border-amber-300 text-amber-900 hover:bg-amber-50"
              >
                <Archive className="w-3.5 h-3.5 mr-1 text-[#D4AF37]" />
                Apenas Arquivar
              </Button>
            )}

            {/* Botão Confirmar Exclusão */}
            <Button
              type="button"
              disabled={
                deletingJornada ||
                checkingVinculos ||
                Boolean(
                  vinculosInfo && vinculosInfo.funcionariosAtivos.length > 0 && !reatribuirParaId,
                )
              }
              onClick={async () => {
                if (!jornadaToDelete) return
                setDeletingJornada(true)
                try {
                  const options =
                    vinculosInfo && vinculosInfo.funcionariosAtivos.length > 0
                      ? { reatribuirPara: reatribuirParaId, desvincularHistorico: true }
                      : { desvincularHistorico: true }

                  await jornadasService.delete(jornadaToDelete.id, options)
                  toast({
                    title: 'Jornada removida com sucesso.',
                    description: options.reatribuirPara
                      ? 'Colaboradores foram reatribuídos para a nova jornada e o registro foi excluído.'
                      : 'O registro foi excluído de forma segura.',
                    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                  })
                  setDeletingJornadaModal(false)
                  loadJornadas()
                } catch (err: any) {
                  toast({
                    title: 'Erro ao excluir jornada',
                    description: err?.message,
                    variant: 'destructive',
                  })
                } finally {
                  setDeletingJornada(false)
                }
              }}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deletingJornada
                ? 'Processando...'
                : vinculosInfo && vinculosInfo.funcionariosAtivos.length > 0
                  ? 'Reatribuir e Excluir'
                  : 'Confirmar Exclusão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Criar / Editar Usuário */}
      <Dialog open={userModalOpen} onOpenChange={setUserModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingUser ? 'Editar Usuário' : 'Novo Usuário Administrador'}
            </DialogTitle>
            <DialogDescription>
              {editingUser
                ? 'Atualize o nome e os dados cadastrais deste administrador.'
                : 'Cadastre um novo usuário com privilégios de administração.'}
            </DialogDescription>
          </DialogHeader>

          {userError && (
            <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{userError}</span>
            </div>
          )}

          <form onSubmit={handleSaveUser} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="adminName" className="text-xs font-semibold">
                Nome Completo <span className="text-red-500">*</span>
              </Label>
              <Input
                id="adminName"
                required
                placeholder="Ex: João da Silva"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="adminEmail" className="text-xs font-semibold">
                E-mail de Acesso <span className="text-red-500">*</span>
              </Label>
              <Input
                id="adminEmail"
                type="email"
                required
                disabled={Boolean(editingUser)}
                placeholder="admin@empresa.com.br"
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
              />
            </div>

            {!editingUser && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="adminPass" className="text-xs font-semibold">
                    Senha (mín. 8 caracteres) <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <Input
                      id="adminPass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="••••••••"
                      value={userPassword}
                      onChange={(e) => setUserPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adminPassConfirm" className="text-xs font-semibold">
                    Confirmar Senha <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="adminPassConfirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={userPasswordConfirm}
                    onChange={(e) => setUserPasswordConfirm(e.target.value)}
                  />
                </div>
              </>
            )}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setUserModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingUser}
                className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold border-0 hover:brightness-110"
              >
                {savingUser ? 'Salvando...' : 'Salvar Usuário'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Excluir Usuário */}
      <Dialog open={deleteUserModal} onOpenChange={setDeleteUserModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir Usuário Administrador</DialogTitle>
            <DialogDescription>
              Tem certeza de que deseja revogar o acesso de{' '}
              <strong>{userToDelete?.name || userToDelete?.nome || userToDelete?.email}</strong>?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={deletingUser}
              onClick={() => setDeleteUserModal(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={deletingUser}
              onClick={handleDeleteUser}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deletingUser ? 'Excluindo...' : 'Confirmar Exclusão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Criar / Editar Feriado */}
      <Dialog open={feriadoModalOpen} onOpenChange={setFeriadoModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center mb-1">
              <Calendar className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <DialogTitle>{editingFeriado ? 'Editar Feriado' : 'Novo Feriado'}</DialogTitle>
            <DialogDescription>
              Feriados dispensam o colaborador da obrigação de ponto. Caso haja trabalho registrado,
              as horas são integralmente creditadas como Banco de Horas.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveFeriado} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="feriadoNomeInput" className="text-xs font-semibold">
                Nome do Feriado <span className="text-red-500">*</span>
              </Label>
              <Input
                id="feriadoNomeInput"
                required
                placeholder="Ex: Nossa Senhora Aparecida"
                value={feriadoNome}
                onChange={(e) => setFeriadoNome(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="feriadoDataInput" className="text-xs font-semibold">
                  Data (AAAA-MM-DD) <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="feriadoDataInput"
                  type="date"
                  required
                  value={feriadoDataInput}
                  onChange={(e) => setFeriadoDataInput(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Tipo de Feriado</Label>
                <Select value={feriadoTipo} onValueChange={(val: any) => setFeriadoTipo(val)}>
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nacional">Nacional</SelectItem>
                    <SelectItem value="estadual">Estadual</SelectItem>
                    <SelectItem value="municipal">Municipal</SelectItem>
                    <SelectItem value="empresa">Empresa / Facultativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Opções de Recorrência e Ativo */}
            <div className="space-y-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={feriadoRecorrente}
                  onChange={(e) => setFeriadoRecorrente(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-[#D4AF37] focus:ring-[#D4AF37]"
                />
                <div>
                  <span className="font-semibold text-slate-800 block">
                    Feriado Recorrente (Repete todo ano na mesma data)
                  </span>
                  <span className="text-[11px] text-slate-500 block">
                    Marque para datas fixas (01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11,
                    25/12). <strong>Deixe desmarcado para feriados móveis</strong> (Carnaval,
                    Sexta-feira Santa, Corpus Christi).
                  </span>
                </div>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer pt-1 border-t border-slate-200">
                <input
                  type="checkbox"
                  checked={feriadoAtivo}
                  onChange={(e) => setFeriadoAtivo(e.target.checked)}
                  className="rounded border-slate-300 text-[#D4AF37] focus:ring-[#D4AF37]"
                />
                <span className="font-semibold text-slate-800">Feriado Ativo no Sistema</span>
              </label>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={savingFeriado}
                onClick={() => setFeriadoModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingFeriado || !feriadoNome.trim() || !feriadoDataInput}
                className="bg-gradient-to-r from-[#D4AF37] via-[#E5C07B] to-[#AA820A] text-slate-950 font-bold border-0 hover:brightness-110"
              >
                {savingFeriado ? 'Salvando...' : 'Salvar Feriado'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Excluir Feriado */}
      <Dialog open={deleteFeriadoModal} onOpenChange={setDeleteFeriadoModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir Feriado</DialogTitle>
            <DialogDescription>
              Tem certeza de que deseja remover o feriado <strong>{feriadoToDelete?.nome}</strong> (
              {feriadoToDelete?.data ? formatBRDate(feriadoToDelete.data.slice(0, 10)) : ''})?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={deletingFeriado}
              onClick={() => setDeleteFeriadoModal(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={deletingFeriado}
              onClick={handleDeleteFeriado}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deletingFeriado ? 'Excluindo...' : 'Confirmar Exclusão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
