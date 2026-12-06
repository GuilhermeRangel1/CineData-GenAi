import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MobileRequestState } from './MobileRequestState'
import { useCatalogMobile } from '../hooks/useCatalogMobile'
import {
  anexarMensagensConversa,
  criarConversa,
  ErroDaApi,
  listarConversas,
  obterCapacidadesGenAi,
  obterConversa,
  perguntarGenAi,
  removerConversa,
  renomearConversa,
} from '../api/client'
import type { ContextoConversaGenAi, ConversaResumo, MensagemConversa, RespostaGenAi } from '../types/api'
import { obterTokenSessao } from '../auth/session'
import { ChatbotAnswer } from './ChatbotAnswer'
import { Dialog } from './Dialog'
import { ChatbotClassicCompanion, ChatbotClassicHeader } from './ChatbotClassic'
import { textoParaExibicao } from './chatbotPresentation'
import './ChatbotHub.css'
import './ChatbotControls.css'
import mobileSparkles from './mobile-chat-sparkles.svg'

const SUGESTOES = [
  'Quais são os 10 filmes com maior receita em BRL?',
  'Qual é o lucro médio em BRL por gênero?',
  'Qual é a nota IMDb média por ano de lançamento?',
]
const MEDIA_HISTORICO_SOBREPOSTO = '(max-width: 850px)'
const CHAVE_APARENCIA = 'cinedata.chatbot.aparencia'
type AparenciaChatbot = 'moderna' | 'classica'
type DialogoConversa =
  | { tipo: 'excluir'; conversa: ConversaResumo }
  | { tipo: 'renomear'; conversa: ConversaResumo; titulo: string }
  | { tipo: 'descartar'; acao: 'nova' | 'sair' | 'salvamento' }
  | { tipo: 'descartar'; acao: 'abrir'; id: string }
type SalvamentoPendente = {
  operacaoId: string
  id: string | null
  idLocal: string
  token: string | null
  pergunta: string
  resposta: RespostaGenAi
}
const AJUDA_SUGESTOES = [
  {
    titulo: 'Explorar o CineData',
    tema: 'explorar',
    perguntas: [
      'O que o chatbot faz?',
      'Como usar a busca de filmes?',
      'Como criar uma lista no CineData?',
      'Como encontro amigos no CineData?',
      'Como funciona a aba Comunidades?',
      'Como funciona o mapa de gostos no CineData?',
    ],
  },
  {
    titulo: 'Painel administrativo',
    tema: 'admin',
    exigeAdmin: true,
    perguntas: ['O que mostra a aba Analytics?'],
  },
  {
    titulo: 'Finanças',
    tema: 'financas',
    perguntas: [
      'Quais são os 10 filmes com maior receita em BRL?',
      'Qual é o lucro médio em BRL por gênero?',
      'Quais filmes têm as maiores margens de lucro?',
      "Quais cinco filmes que custaram até R$ 10 milhões deram mais lucro? Só nome e lucro em reais.",
      "Que porcentagem dos filmes de ficção científica de 2016 a 2024 deu lucro, entre os que têm orçamento e bilheteria registrados?",
      "Desde 2016, quais dez filmes já lançados deram mais lucro, com nota IMDb 8 pra cima, 10 mil votos ou mais e bilheteria maior que o dobro do orçamento positivo? Só nome e lucro em reais.",
      "Que porcentagem de toda a grana de bilheteria em 2023 foi pros dez que mais venderam?",
      "Que cinco filmes de 2023 ficaram mais no prejuízo e de quanto foi a perda de cada um?",
      "Das animações que saíram ano passado, quais recuperaram pelo menos o orçamento na bilheteria?",
      "Quais filmes de ação já lançados neste ano têm custo e arrecadação no catálogo? Me dá os dois números.",
      "Entre as cinco maiores produções de 2023 por orçamento, quais ficaram abaixo do ponto de equilíbrio? Quanto faltou?",
      "Qual o valor que fica no meio dos orçamentos dos filmes de terror de 2024, ou seja, a mediana?",
      "Que filmes lançados em 2023 aparecem nos dois rankings de dez, o de maior receita e o de maior lucro?",
      "Se juntar orçamento e bilheteria das animações de 2023, quanto arrecadaram por real gasto?",
    ],
  },
  {
    titulo: 'Popularidade e notas',
    tema: 'notas',
    perguntas: [
      'Quais são os 5 filmes mais populares?',
      'Em quais filmes há maior divergência entre as notas TMDB e IMDb?',
      'Qual é a nota IMDb média por ano de lançamento?',
      "Quais os 10 documentários mais bem avaliados no IMDb de 2016 a 2024, com pelo menos mil votos? Em empate, quem tem mais votos fica na frente. Só os títulos.",
      "Quais os cinco filmes mais bem avaliados no IMDb que têm pelo menos 5 mil votos lá, algum voto no TMDB e nota pelo menos um ponto menor no TMDB? Desempata por votos no IMDb. Só os títulos.",
      "De 2016 a 2024, as animações tiveram a melhor média no IMDb em que ano? Só vale ano com pelo menos dez avaliadas. Me dá o ano e a média.",
      "Que filmes mais bombaram ano passado?",
      'O que explica a mudança na nota média no IMDb dos filmes do catálogo entre 2022 e 2023?',
      "Em 2019, que filmes chegaram a 8 de nota e a dez mil votos ou mais em ambos, IMDb e TMDB? Quero nota e número de votos de cada um dos dois.",
      "Que títulos deixam o top 10 por nota IMDb se o mínimo de votos mudar de 1.000 pra 10.000? Quero nota e votos, com votos como desempate de nota.",
    ],
  },
  {
    titulo: 'Elenco e direção',
    tema: 'pessoas',
    perguntas: [
      'Qual ator participou de mais filmes nos últimos cinco anos?',
      'Quais diretores têm a maior nota IMDb média considerando no mínimo cinco filmes?',
      'Qual dupla de ator e diretor trabalhou junta em mais filmes?',
      "Quem dirigiu o DiCaprio pelo menos duas vezes? Me dá os nomes na ordem da maior nota média no IMDb.",
      "Me mostra o elenco do filme Barbie que saiu em 2023.",
      "Em que filmes dirigido pelo Martin Scorsese o Leonardo DiCaprio apareceu como ator? Lista título e ano.",
      "Quais foram os cinco pares de atores que dividiram mais filmes de terror em 2023? Diz quantos por par. Ordena os dois nomes de cada par alfabeticamente e usa os nomes pra desempatar.",
      "Quais diretores, de 2016 pra cá, dirigiram ao menos um terror e uma comédia? Até dez em ordem alfabética.",
      "Quem assina a direção desse aí?",
    ],
  },
  {
    titulo: 'Gêneros e produtoras',
    tema: 'generos',
    perguntas: [
      'Quantos filmes existem associados a cada gênero?',
      'Qual produtora acumulou o maior lucro total em BRL?',
      'Qual gênero tem a maior margem média de lucro?',
      "De 2016 a 2024, em que anos saiu mais terror que comédia? Só os anos.",
      "Quais foram os três gêneros com maior lucro médio em reais de 2016 a 2024?",
      "Quais cinco produtoras têm a maior porcentagem de filmes lucrativos, entre as com pelo menos dez filmes com custo e bilheteria informados? Só nome e percentual.",
      "Em quais anos a comédia teve mais filmes lançados, mas terror teve lucro médio maior? Quero as duas médias e as duas contagens. Conta as estreias mesmo quando não se sabe a receita ou o orçamento.",
      "De 2022 pra 2023, onde a arrecadação total cresceu mais, por gênero? Quanto aumentou em reais?",
      'O que explica o aumento da bilheteria das animações de 2022 para 2023?',
      'O que explica a mudança no lucro total dos filmes do catálogo entre 2022 e 2023?',
      "Entre os gêneros de 2024, qual teve a maior fatia de filmes com os dois valores registrados, custo e bilheteria? Qual a porcentagem?",
      "Quantos lançamentos teve por gênero nos cinco anos mais recentes?",
      "Em 2024, quem são as cinco produtoras que mais fizeram filmes em coprodução? Quantos filmes com outra produtora cada uma fez?",
      "Das cinco produtoras que mais produziram filmes em 2023, me dá o título que rendeu a maior bilheteria de cada uma em 2023 e o valor em reais.",
      "Que produtora usou a maior variedade de diretores em 2024? Quantos diretores distintos?",
    ],
  },
  {
    titulo: 'Avaliações do público',
    tema: 'avaliacoes',
    perguntas: [
      'Quais filmes têm a maior quantidade de avaliações de usuários?',
      'Qual filme tem a maior divergência entre a média dos usuários e a nota IMDb?',
    ],
  },
]
const CONTEXTO_DAS_SUGESTOES: Readonly<Record<string, string | null | undefined>> = {
  "Quem assina a direção desse aí?": null,
}
type MensagemAssistente = MensagemConversa & { resposta?: RespostaGenAi }

function contextoDaConversa(mensagens: MensagemAssistente[]): ContextoConversaGenAi[] {
  const contexto = mensagens.flatMap((mensagem, indice) => {
    const perguntaAnterior = mensagens[indice - 1]
    if (mensagem.role !== 'assistant' || !mensagem.resposta || perguntaAnterior?.role !== 'user') return []
    const { metadata } = mensagem.resposta
    return [{
      question: perguntaAnterior.conteudo,
      metric: metadata.metric,
      unit: metadata.unit,
      period: metadata.period,
      population: metadata.population,
    }]
  })
  return contexto.slice(-10)
}

function criarIdConversa() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function PanelIcon() {
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="2" /><path d="M7.5 4v12" /></svg>
}

function AppearanceIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <path d="M3 9h18M7 13h3m-3 3h7" />
    </svg>
  )
}

function TemporaryIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 10l1.5-4.5a1 1 0 0 1 1.3-.6L12 6l3.2-1.1a1 1 0 0 1 1.3.6L18 10M3 10.5h18M10 16.5h4" /><circle cx="7.5" cy="16.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /></svg>
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12 20 4l-5 16-3-7-8-1Zm8 1 8-9" />
    </svg>
  )
}

export function ChatbotHub({ isAdmin = false, isAuthenticated = false, visible = true, onSessionExpired, onOpenAnalytics }: {
  isAdmin?: boolean
  isAuthenticated?: boolean
  visible?: boolean
  onSessionExpired?: () => void
  onOpenAnalytics?: () => void
}) {
  const [aparencia, setAparencia] = useState<AparenciaChatbot>(() => {
    try {
      return window.localStorage.getItem(CHAVE_APARENCIA) === 'classica' ? 'classica' : 'moderna'
    } catch {
      return 'moderna'
    }
  })
  const mobile = useCatalogMobile()
  const classica = !mobile && aparencia === 'classica'
  const [mensagens, setMensagens] = useState<MensagemAssistente[]>([])
  const ultimaPerguntaRespondida = contextoDaConversa(mensagens).at(-1)?.question
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState('')
  const [perguntaFalhou, setPerguntaFalhou] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [progresso, setProgresso] = useState('')
  const [ajudaAberta, setAjudaAberta] = useState(false)
  const [edicao, setEdicao] = useState<{ id: string; titulo: string; erro?: string } | null>(null)
  const [salvandoTitulo, setSalvandoTitulo] = useState(false)
  const [dialogo, setDialogo] = useState<DialogoConversa | null>(null)
  const dialogoAberto = dialogo !== null
  const [erroDialogo, setErroDialogo] = useState('')
  const [excluindo, setExcluindo] = useState(false)
  const formularioEdicao = useRef<HTMLFormElement>(null)
  const editandoTitulo = edicao !== null

  useEffect(() => {
    if (!editandoTitulo || salvandoTitulo) return
    function cancelarAoClicarFora(event: PointerEvent) {
      if (event.target instanceof Node && !formularioEdicao.current?.contains(event.target)) setEdicao(null)
    }
    document.addEventListener('pointerdown', cancelarAoClicarFora)
    return () => document.removeEventListener('pointerdown', cancelarAoClicarFora)
  }, [editandoTitulo, salvandoTitulo])

  function cancelarEdicao() {
    const linha = formularioEdicao.current?.closest('li')
    setEdicao(null)
    window.requestAnimationFrame(() => linha?.querySelector<HTMLButtonElement>('.chatbot-history-more')?.focus({ preventScroll: true }))
  }
  const [historicoAberto, setHistoricoAberto] = useState(() => window.matchMedia?.('(min-width: 851px)').matches ?? false)
  const [historicoSobreposto, setHistoricoSobreposto] = useState(
    () => window.matchMedia?.(MEDIA_HISTORICO_SOBREPOSTO).matches ?? false,
  )
  const [conversasSalvas, setConversasSalvas] = useState<ConversaResumo[]>([])
  const revisaoHistorico = useRef(0)
  const [conversaAtiva, setConversaAtiva] = useState<string | null>(null)
  const [tituloConversaAtiva, setTituloConversaAtiva] = useState('')
  const [modoTemporario, setModoTemporario] = useState(!isAuthenticated)
  const [carregandoHistorico, setCarregandoHistorico] = useState(false)
  const [abrindoConversa, setAbrindoConversa] = useState(false)
  const [erroHistorico, setErroHistorico] = useState('')
  const [salvamentoPendente, setSalvamentoPendente] = useState<SalvamentoPendente | null>(null)
  const [repetindoSalvamento, setRepetindoSalvamento] = useState(false)
  const [versaoHistorico, setVersaoHistorico] = useState(0)
  const [analiseDisponivel, setAnaliseDisponivel] = useState<boolean | null>(null)
  const conversa = useRef<HTMLDivElement>(null)
  const acompanharConversa = useRef(true)
  const [mostrarIrAoFim, setMostrarIrAoFim] = useState(false)
  const entrada = useRef<HTMLTextAreaElement>(null)
  const botaoAjuda = useRef<HTMLButtonElement>(null)
  const botaoHistorico = useRef<HTMLButtonElement>(null)
  const painelHistorico = useRef<HTMLElement>(null)
  const devolverFocoHistorico = useRef(false)
  const paginaChatbot = useRef<HTMLElement>(null)
  const idConversa = useRef(criarIdConversa())

  useEffect(() => {
    let active = true
    void obterCapacidadesGenAi().then((capacidades) => {
      if (active) setAnaliseDisponivel(capacidades.analytics_available)
    }).catch(() => {
      // A API da pergunta ainda informa erros caso a verificação falhe.
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!isAuthenticated) {
      setConversasSalvas([])
      setConversaAtiva(null)
      setTituloConversaAtiva('')
      setModoTemporario(true)
      setErroHistorico('')
      return
    }
    setModoTemporario(false)
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated) return
    const controller = new AbortController()
    setCarregandoHistorico(true)
    setErroHistorico('')
    async function carregarHistorico() {
      try {
        while (!controller.signal.aborted) {
          const revisao = revisaoHistorico.current
          const items = await listarConversas(controller.signal)
          if (controller.signal.aborted) return
          if (revisao !== revisaoHistorico.current) continue
          setConversasSalvas(items)
          return
        }
      } catch {
        if (!controller.signal.aborted) setErroHistorico('Não foi possível carregar suas conversas.')
      } finally {
        if (!controller.signal.aborted) setCarregandoHistorico(false)
      }
    }
    void carregarHistorico()
    return () => controller.abort()
  }, [isAuthenticated, versaoHistorico])

  useEffect(() => {
    const painel = conversa.current
    if (painel && acompanharConversa.current) painel.scrollTop = painel.scrollHeight
  }, [mensagens, carregando, progresso, erro, abrindoConversa, visible])

  useEffect(() => {
    const campo = entrada.current
    if (!campo) return
    campo.style.height = ''
    if (texto) campo.style.height = `${Math.min(campo.scrollHeight, 160)}px`
  }, [texto, visible])

  function irAoFim() {
    acompanharConversa.current = true
    setMostrarIrAoFim(false)
    const painel = conversa.current
    if (painel) painel.scrollTop = painel.scrollHeight
  }

  useEffect(() => {
    if (!visible) return
    if (!historicoAberto) {
      if (devolverFocoHistorico.current) {
        devolverFocoHistorico.current = false
        botaoHistorico.current?.focus()
      }
      return
    }
    if (classica || dialogoAberto) return
    if (historicoSobreposto) painelHistorico.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    function fecharHistorico(event: KeyboardEvent) {
      if (event.key !== 'Escape' || (event.target instanceof Element && event.target.closest('[popover]'))) return
      if (event.defaultPrevented) return
      fecharPainelHistorico()
    }
    document.addEventListener('keydown', fecharHistorico)
    return () => document.removeEventListener('keydown', fecharHistorico)
  }, [classica, dialogoAberto, historicoAberto, historicoSobreposto, visible])

  useEffect(() => {
    const media = window.matchMedia?.(MEDIA_HISTORICO_SOBREPOSTO)
    if (!media) return
    const atualizar = (event: MediaQueryListEvent) => setHistoricoSobreposto(event.matches)
    media.addEventListener('change', atualizar)
    return () => media.removeEventListener('change', atualizar)
  }, [])

  useEffect(() => {
    const pagina = paginaChatbot.current
    const viewport = window.visualViewport
    if (!pagina || !viewport) return
    const atualizarAltura = () => pagina.style.setProperty('--chat-visible-height', `${viewport.height}px`)
    atualizarAltura()
    viewport.addEventListener('resize', atualizarAltura)
    return () => viewport.removeEventListener('resize', atualizarAltura)
  }, [])

  function fecharPainelHistorico() {
    devolverFocoHistorico.current = true
    setHistoricoAberto(false)
  }

  function manterFocoNoHistorico(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Tab' || !historicoSobreposto) return
    const botoes = [...(painelHistorico.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary') ?? [])]
      .filter((elemento) => elemento.getClientRects().length > 0)
    const primeiro = botoes[0]
    const ultimo = botoes[botoes.length - 1]
    if (!primeiro || !ultimo) return
    if (event.shiftKey && document.activeElement === primeiro) {
      event.preventDefault()
      ultimo.focus()
    } else if (!event.shiftKey && document.activeElement === ultimo) {
      event.preventDefault()
      primeiro.focus()
    }
  }

  async function salvarResposta(pendente: SalvamentoPendente, repeticao = false) {
    if (pendente.token !== obterTokenSessao()) return
    const idLocalAtual = idConversa.current
    let { id } = pendente
    try {
      if (!id) {
        const criada = await criarConversa(pendente.pergunta.slice(0, 120), pendente.operacaoId)
        id = criada.id
        if (pendente.token !== obterTokenSessao()) return
        if (idConversa.current === pendente.idLocal) {
          setConversaAtiva(id)
          setTituloConversaAtiva(criada.titulo)
        }
      }
      const atualizada = await anexarMensagensConversa(id, [
        { role: 'user', content: pendente.pergunta },
        { role: 'assistant', content: pendente.resposta.answer, response_data: pendente.resposta },
      ], pendente.operacaoId)
      if (pendente.token !== obterTokenSessao()) return
      if (repeticao && conversaAtiva === id && idLocalAtual !== pendente.idLocal && idConversa.current === idLocalAtual) {
        setMensagens(atualizada.mensagens.map(({ role, content, response_data }) => ({
          role, conteudo: content, resposta: response_data ?? undefined,
        })))
      }
      const { titulo, created_at, updated_at } = atualizada
      revisaoHistorico.current += 1
      setConversasSalvas((atuais) => [{ id: atualizada.id, titulo, created_at, updated_at }, ...atuais.filter((conversa) => conversa.id !== atualizada.id)])
      setSalvamentoPendente(null)
    } catch {
      if (pendente.token === obterTokenSessao()) setSalvamentoPendente({ ...pendente, id })
    }
  }

  async function repetirSalvamento() {
    if (!salvamentoPendente || repetindoSalvamento || abrindoConversa) return
    setRepetindoSalvamento(true)
    try {
      await salvarResposta(salvamentoPendente, true)
    } finally {
      setRepetindoSalvamento(false)
    }
  }

  async function enviar(mensagem = texto, adicionarAoHistorico = true) {
    const conteudo = mensagem.trim()
    if (!conteudo || carregando || abrindoConversa || salvamentoPendente) return
    const token = obterTokenSessao()
    const idLocal = idConversa.current
    irAoFim()

    if (adicionarAoHistorico) {
      const mensagemUsuario: MensagemConversa = { role: 'user', conteudo }
      setMensagens((atuais) => [...atuais, mensagemUsuario])
    }
    if (adicionarAoHistorico) setTexto('')
    setErro('')
    setPerguntaFalhou('')
    setAjudaAberta(false)
    setProgresso('Entendendo sua pergunta…')
    setCarregando(true)

    try {
      const resposta = await perguntarGenAi(
        conteudo,
        contextoDaConversa(mensagens),
        idConversa.current,
        (etapa) => setProgresso(etapa.message),
      )
      setMensagens((atuais) => [...atuais, { role: 'assistant', conteudo: resposta.answer, resposta }])
      setPerguntaFalhou('')
      if (isAuthenticated && !modoTemporario) {
        await salvarResposta({ operacaoId: criarIdConversa(), id: conversaAtiva, idLocal, token, pergunta: conteudo, resposta })
      }
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.status === 401) {
        onSessionExpired?.()
        setErro('Sua sessão expirou. Entre novamente para continuar.')
        setPerguntaFalhou(conteudo)
      } else if (falha instanceof ErroDaApi && falha.codigo === 'ambiguous_question') {
        setErro(`Preciso de um detalhe para continuar: ${falha.message}`)
      } else if (falha instanceof ErroDaApi && falha.codigo === 'guardrail_rejected') {
        setErro(falha.message)
        setPerguntaFalhou('')
      } else if (falha instanceof ErroDaApi && falha.codigo === 'provider_not_configured') {
        setAnaliseDisponivel(false)
        setErro(falha.message)
        setPerguntaFalhou('')
      } else if (falha instanceof ErroDaApi && falha.codigo === 'network_error') {
        setErro(falha.message)
        setPerguntaFalhou(conteudo)
      } else if (falha instanceof ErroDaApi && ['query_timeout', 'service_error', 'stream_error'].includes(falha.codigo ?? '')) {
        setErro('Não consegui concluir esta consulta agora. Tente novamente em instantes.')
        setPerguntaFalhou(conteudo)
      } else {
        setErro(falha instanceof Error ? falha.message : 'Não consegui responder agora. Tente novamente.')
        setPerguntaFalhou(conteudo)
      }
    } finally {
      setCarregando(false)
      setProgresso('')
    }
  }

  function enviarFormulario(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void enviar()
  }

  function limparConversa(focarEntrada = true) {
    if (carregando) return
    irAoFim()
    setMensagens([])
    setTexto('')
    setErro('')
    setPerguntaFalhou('')
    setAjudaAberta(false)
    idConversa.current = criarIdConversa()
    if (focarEntrada) entrada.current?.focus({ preventScroll: true })
  }

  function iniciarConversa(temporaria: boolean, focarEntrada = true) {
    if (carregando || abrindoConversa) return
    limparConversa(focarEntrada)
    setConversaAtiva(null)
    setTituloConversaAtiva('')
    setModoTemporario(temporaria || !isAuthenticated)
  }

  async function abrirConversa(id: string, descarteConfirmado = false) {
    if (carregando || abrindoConversa || repetindoSalvamento || id === conversaAtiva) return
    if (!descarteConfirmado && ((modoTemporario && mensagens.length) || texto.trim())) {
      abrirDialogo({ tipo: 'descartar', acao: 'abrir', id })
      return
    }
    setAbrindoConversa(true)
    setErro('')
    setPerguntaFalhou('')
    try {
      const conversaSalva = await obterConversa(id)
      irAoFim()
      setMensagens(conversaSalva.mensagens.map((mensagem) => ({
        role: mensagem.role,
        conteudo: mensagem.content,
        resposta: mensagem.response_data ?? undefined,
      })))
      setConversaAtiva(id)
      setTexto('')
      setTituloConversaAtiva(conversaSalva.titulo)
      setModoTemporario(false)
      idConversa.current = criarIdConversa()
      if (!classica && historicoSobreposto) fecharPainelHistorico()
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível abrir esta conversa.')
    } finally {
      setAbrindoConversa(false)
    }
  }

  function abrirDialogo(proximo: DialogoConversa) {
    if (carregando || abrindoConversa || excluindo || salvandoTitulo) return
    if (proximo.tipo === 'excluir' && proximo.conversa.id === salvamentoPendente?.id) return
    setErroDialogo('')
    setDialogo(proximo)
  }

  async function excluirConversa(conversaSalva: ConversaResumo) {
    if (excluindo) return
    const { id } = conversaSalva
    setExcluindo(true)
    try {
      await removerConversa(id)
      revisaoHistorico.current += 1
      setConversasSalvas((atuais) => atuais.filter((conversa) => conversa.id !== id))
      if (conversaAtiva === id) iniciarConversa(false)
      setDialogo(null)
    } catch (falha) {
      setErroDialogo(falha instanceof Error ? falha.message : 'Não foi possível excluir esta conversa.')
    } finally {
      setExcluindo(false)
    }
  }

  async function salvarTitulo(conversa: ConversaResumo, titulo = edicao?.titulo.trim()) {
    if (!titulo || salvandoTitulo) return
    if (titulo === conversa.titulo) {
      setEdicao(null)
      if (classica) setDialogo(null)
      return
    }
    setSalvandoTitulo(true)
    try {
      const atualizada = await renomearConversa(conversa.id, titulo)
      revisaoHistorico.current += 1
      setConversasSalvas((atuais) => atuais.map((item) => item.id === atualizada.id ? atualizada : item))
      if (conversaAtiva === atualizada.id) setTituloConversaAtiva(atualizada.titulo)
      setEdicao(null)
      if (classica) setDialogo(null)
    } catch (falha) {
      const mensagem = falha instanceof Error ? falha.message : 'Não foi possível renomear esta conversa.'
      if (classica) setErroDialogo(mensagem)
      else setEdicao({ id: conversa.id, titulo, erro: mensagem })
    } finally {
      setSalvandoTitulo(false)
    }
  }

  function alternarTemporario() {
    if ((modoTemporario && mensagens.length) || texto.trim()) {
      abrirDialogo({ tipo: 'descartar', acao: 'sair' })
      return
    }
    iniciarConversa(!modoTemporario, false)
  }

  function iniciarNovaDaLateral() {
    iniciarConversa(false)
    if (historicoAberto && historicoSobreposto) fecharPainelHistorico()
  }

  function novaConversaDaLateral() {
    if ((modoTemporario && mensagens.length) || texto.trim()) {
      abrirDialogo({ tipo: 'descartar', acao: 'nova' })
      return
    }
    iniciarNovaDaLateral()
  }

  const mobileResponseFailed = Boolean(mobile && erro && perguntaFalhou && !texto.trim())
  const tituloDialogo = dialogo?.tipo === 'excluir' ? 'Excluir conversa'
    : dialogo?.tipo === 'renomear' ? 'Renomear conversa'
    : dialogo?.acao === 'salvamento' ? 'Descartar salvamento pendente'
    : modoTemporario ? 'Descartar conversa temporária' : 'Descartar rascunho'

  return (
    <main className={`chatbot-page chatbot-motion-on${modoTemporario ? ' chatbot-page--temporary' : ''}${classica ? ' chatbot-page--classic' : ''}`} id="chatbot" ref={paginaChatbot}>
      {classica && <ChatbotClassicHeader />}
      <div className="chatbot-content">
        <section className={`chatbot-chat-area ${mensagens.length ? 'has-messages' : ''}`} aria-label="Conversa no chatbot">
          {!classica && historicoAberto && <button className="chatbot-sidebar-backdrop" type="button" tabIndex={-1} aria-hidden="true" onClick={fecharPainelHistorico} />}
          {!classica && <aside ref={painelHistorico} inert={!historicoAberto && historicoSobreposto} onKeyDown={manterFocoNoHistorico} className={`chatbot-sidebar ${historicoAberto ? 'is-open' : ''}`} id="chatbot-history" aria-label="Histórico de conversas" role={historicoSobreposto && historicoAberto ? 'dialog' : undefined} aria-modal={historicoSobreposto && historicoAberto || undefined}>
            <section className="chatbot-history" aria-label={isAuthenticated ? 'Conversas salvas' : 'Conversa temporária'}>
              <div className="chatbot-history-toolbar">
                <button
                  ref={historicoSobreposto ? undefined : botaoHistorico}
                  className="chatbot-history-toggle" type="button" aria-expanded={historicoAberto}
                  aria-controls="chatbot-history" aria-label={historicoAberto ? 'Ocultar conversas' : 'Mostrar conversas'}
                  title={historicoAberto ? 'Ocultar conversas' : 'Mostrar conversas'}
                  onClick={historicoAberto ? fecharPainelHistorico : () => setHistoricoAberto(true)}
                ><PanelIcon /></button>
              </div>
              <button className="chatbot-new-conversation" type="button" onClick={novaConversaDaLateral} disabled={carregando || abrindoConversa} aria-label="Nova conversa" title="Nova conversa">
                <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5M8 12l.5-3L15 2.5 17.5 5 11 11.5z" /></svg><span className="chatbot-rail-label">Nova conversa</span>
              </button>
              {historicoAberto && <div className="chatbot-recent-list">
              <strong>{isAuthenticated ? 'Recentes' : 'Conversa temporária'}</strong>
              {!isAuthenticated ? <p>Entre na sua conta para salvar conversas.</p> : carregandoHistorico ? <p>Carregando conversas…</p> : erroHistorico ? <p className="chatbot-history-error">{erroHistorico} <button type="button" onClick={() => setVersaoHistorico((versao) => versao + 1)}>Tentar novamente</button></p> : conversasSalvas.length === 0 ? <p>Nenhuma conversa salva ainda.</p> : (
                <ul>{conversasSalvas.map((conversaSalva) => (
                  <li key={conversaSalva.id} className={conversaAtiva === conversaSalva.id ? 'is-active' : undefined}>
                    {edicao?.id === conversaSalva.id ? (
                      <form ref={formularioEdicao} className="chatbot-rename-form" onSubmit={(event) => { event.preventDefault(); void salvarTitulo(conversaSalva) }}>
                        <label className="sr-only" htmlFor={`chatbot-title-${conversaSalva.id}`}>Nome da conversa</label>
                        <input id={`chatbot-title-${conversaSalva.id}`} value={edicao.titulo} maxLength={120}
                          autoFocus onFocus={(event) => event.currentTarget.select()}
                          onChange={(event) => setEdicao({ id: conversaSalva.id, titulo: event.currentTarget.value })}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') { event.stopPropagation(); if (!salvandoTitulo) cancelarEdicao() }
                          }} readOnly={salvandoTitulo} />
                        <button type="submit" aria-label="Salvar título" title="Salvar título" disabled={salvandoTitulo || !edicao.titulo.trim()}>
                          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" /></svg>
                        </button>
                        <button type="button" aria-label="Cancelar edição" title="Cancelar edição" disabled={salvandoTitulo} onClick={cancelarEdicao}>
                          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
                        </button>
                        {edicao.erro && <p role="alert">{edicao.erro}</p>}
                      </form>
                    ) : (
                      <>
                        <button type="button" title={conversaSalva.titulo} aria-current={conversaAtiva === conversaSalva.id || undefined} onClick={() => void abrirConversa(conversaSalva.id)} disabled={carregando || abrindoConversa || repetindoSalvamento}>{conversaSalva.titulo}</button>
                        <button className="chatbot-history-more" type="button" aria-label={`Ações para ${conversaSalva.titulo}`}
                          popoverTarget={`chatbot-menu-${conversaSalva.id}`}
                          onClick={(event) => {
                            const anchor = event.currentTarget.getBoundingClientRect()
                            const menu = document.getElementById(`chatbot-menu-${conversaSalva.id}`)
                            menu?.style.setProperty('--menu-left', `${Math.max(8, Math.min(anchor.right - 152, window.innerWidth - 160))}px`)
                            menu?.style.setProperty('--menu-top', `${anchor.bottom + 98 < window.innerHeight ? anchor.bottom + 4 : Math.max(8, anchor.top - 94)}px`)
                          }}>⋯</button>
                        <div className="chatbot-conversation-menu" popover="auto" id={`chatbot-menu-${conversaSalva.id}`}>
                          <button type="button" onClick={(event) => { event.currentTarget.parentElement?.hidePopover(); setEdicao({ id: conversaSalva.id, titulo: conversaSalva.titulo }) }} disabled={carregando || abrindoConversa}><span aria-hidden="true">✎</span>Renomear</button>
                          <button type="button" onClick={(event) => { event.currentTarget.parentElement?.hidePopover(); abrirDialogo({ tipo: 'excluir', conversa: conversaSalva }) }} disabled={carregando || abrindoConversa || conversaSalva.id === salvamentoPendente?.id}><span aria-hidden="true">⌫</span>Excluir</button>
                        </div>
                      </>
                    )}
                  </li>
                ))}</ul>
              )}
              </div>}
            </section>
          </aside>}
          {classica && <ChatbotClassicCompanion temporary={modoTemporario} loading={carregando}>
            <section className="chatbot-history" aria-label={isAuthenticated ? 'Conversas salvas' : 'Nova conversa'}>
              <div><strong>{isAuthenticated ? 'Suas conversas' : 'Conversa temporária'}</strong><button className="chatbot-history-create" type="button" aria-label="Criar nova conversa" title="Nova conversa" onClick={novaConversaDaLateral} disabled={carregando}><span aria-hidden="true" /></button></div>
              {!isAuthenticated ? <p>Entre na sua conta para salvar conversas.</p> : carregandoHistorico ? <p>Carregando conversas…</p> : erroHistorico ? <p className="chatbot-history-error">{erroHistorico} <button type="button" onClick={() => setVersaoHistorico((versao) => versao + 1)}>Tentar novamente</button></p> : conversasSalvas.length === 0 ? <p>Nenhuma conversa salva ainda.</p> : (
                <ul>{conversasSalvas.map((conversaSalva) => (
                  <li key={conversaSalva.id} className={conversaAtiva === conversaSalva.id ? 'is-active' : undefined}>
                    <button type="button" onClick={() => void abrirConversa(conversaSalva.id)} disabled={carregandoHistorico || repetindoSalvamento}>{conversaSalva.titulo}</button>
                    <span><button type="button" aria-label={`Renomear ${conversaSalva.titulo}`} onClick={() => abrirDialogo({ tipo: 'renomear', conversa: conversaSalva, titulo: conversaSalva.titulo })}>✎</button><button type="button" aria-label={`Excluir ${conversaSalva.titulo}`} disabled={conversaSalva.id === salvamentoPendente?.id} onClick={() => abrirDialogo({ tipo: 'excluir', conversa: conversaSalva })}>×</button></span>
                  </li>
                ))}</ul>
              )}
            </section>
          </ChatbotClassicCompanion>}
          <div className="chatbot-chat-column" inert={!classica && historicoSobreposto && historicoAberto}>
            {mobile && <div className="chatbot-mobile-intro">
              <h1>Chatbot</h1>
              <p>{!isAuthenticated ? 'Chat temporário · Entre para salvar conversas.' : modoTemporario ? 'Chat temporário' : tituloConversaAtiva || 'Suas conversas'}</p>
            </div>}
            <div className="chatbot-conversation-heading">
            <div className="chatbot-conversation-title">
              {!classica && historicoSobreposto && (
                <button ref={botaoHistorico} className="chatbot-history-toggle" type="button" aria-expanded={historicoAberto}
                  aria-controls="chatbot-history" aria-label={mobile ? 'Histórico' : 'Mostrar conversas'} title={mobile ? 'Histórico' : 'Mostrar conversas'}
                  onClick={() => setHistoricoAberto(true)}>{mobile ? 'Histórico' : <PanelIcon />}</button>
              )}
              <h1>{abrindoConversa ? 'Abrindo conversa…' : modoTemporario ? 'Chat temporário' : tituloConversaAtiva || 'Conversas'}</h1>
            </div>
            <div className="chatbot-conversation-actions">
              <button
                className="chatbot-layout-trigger"
                type="button"
                aria-label={classica ? 'Usar interface Moderna' : 'Usar interface Clássica'}
                onClick={() => {
                  const novaAparencia = classica ? 'moderna' : 'classica'
                  setAparencia(novaAparencia)
                  try {
                    window.localStorage.setItem(CHAVE_APARENCIA, novaAparencia)
                  } catch {
                    // A preferência continua valendo nesta sessão.
                  }
                }}
              >
                <AppearanceIcon />
              </button>
              <button
                className={`chatbot-temporary-trigger ${modoTemporario ? 'is-active' : ''}`}
                type="button"
                aria-pressed={modoTemporario}
                aria-label={modoTemporario ? 'Desativar modo temporário' : 'Iniciar conversa temporária'}
                title={!isAuthenticated ? 'Entre na sua conta para alternar entre conversas salvas e temporárias' : undefined}
                onClick={alternarTemporario}
                disabled={carregando || abrindoConversa || !isAuthenticated}
              >
                <TemporaryIcon />
              </button>
              <button
                ref={botaoAjuda}
                className="chatbot-help-trigger"
                type="button"
                aria-expanded={ajudaAberta}
                aria-controls={ajudaAberta ? 'chatbot-help-panel' : undefined}
                onClick={() => setAjudaAberta((aberta) => !aberta)}
                onKeyDown={(event) => { if (event.key === 'Escape') setAjudaAberta(false) }}
              >Ajuda</button>
            </div>
          </div>
          {analiseDisponivel === false && (
            <div className="chatbot-setup-notice" aria-label="Configuração do chatbot">
              <strong>Consultas aos filmes precisam de um provedor de IA configurado.</strong>
              <span>Configure Gemini, Groq ou OpenRouter em <code>genai/.env</code> e recrie o serviço GenAI. A ajuda sobre o CineData continua disponível.</span>
            </div>
          )}
          {ajudaAberta && (
            <div
              className="chatbot-help-panel"
              id="chatbot-help-panel"
              role="region"
              aria-label="Perguntas sugeridas"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setAjudaAberta(false)
                  botaoAjuda.current?.focus()
                }
              }}
            >
              {mobile && <div className="chatbot-mobile-help-heading">
                <h2>Ajuda</h2>
                <button type="button" onClick={() => { setAjudaAberta(false); botaoAjuda.current?.focus() }}>Fechar</button>
              </div>}
              {AJUDA_SUGESTOES.filter((grupo) => !grupo.exigeAdmin || isAdmin).map((grupo) => (
                <div className={`chatbot-help-group chatbot-help-group--${grupo.tema}`} key={grupo.titulo}>
                  <h3>{grupo.titulo}</h3>
                  {grupo.perguntas.map((pergunta) => {
                    const contexto = CONTEXTO_DAS_SUGESTOES[pergunta]
                    const contextoPendente = contexto === null
                      ? ultimaPerguntaRespondida !== undefined
                      : contexto !== undefined && ultimaPerguntaRespondida !== contexto
                    const semProvedor = analiseDisponivel === false
                      && grupo.tema !== 'explorar' && grupo.tema !== 'admin'
                    const instrucao = contexto === null ? 'Em uma conversa nova' : contexto
                      ? `Depois de: ${contexto}`
                      : undefined
                    return (
                      <button
                        key={pergunta}
                        type="button"
                        disabled={carregando || !!salvamentoPendente || semProvedor || contextoPendente}
                        title={semProvedor ? 'Configure um provedor de IA para consultar os filmes' : instrucao}
                        onClick={() => void enviar(pergunta)}
                      >
                        {instrucao ? `${pergunta} · ${instrucao}` : pergunta}
                        <span aria-hidden="true">↗</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
          {abrindoConversa ? (
            <div className="chatbot-opening" role="status">Carregando mensagens salvas…</div>
          ) : mensagens.length === 0 && conversaAtiva ? (
            <div className="chatbot-opening">
              <strong>{tituloConversaAtiva || 'Conversa salva'}</strong>
              <span>Esta conversa ainda não tem mensagens salvas.</span>
            </div>
          ) : mensagens.length === 0 ? (
            <div className="chatbot-welcome">
              {mobile && <span className="chatbot-mobile-welcome-icon" aria-hidden="true"><img src={mobileSparkles} alt="" /></span>}
              <h2>{mobile ? 'O que você quer descobrir?' : 'O que você quer descobrir sobre filmes?'}</h2>
              {mobile && <p>Experimente uma pergunta sobre cinema.</p>}
            </div>
          ) : (
            <div className="chatbot-messages" ref={conversa} role="log" tabIndex={0} aria-label="Histórico da conversa" aria-live="polite" aria-relevant="additions text" onScroll={(event) => {
              const painel = event.currentTarget
              const noFim = painel.scrollHeight - painel.scrollTop - painel.clientHeight <= 64
              acompanharConversa.current = noFim
              setMostrarIrAoFim(!noFim)
            }}>
              {mensagens.map((mensagem, indice) => (
                <article key={`${indice}-${mensagem.role}`} className={`chatbot-message chatbot-message--${mensagem.role}`} data-chatbot-result={mensagem.resposta ? '' : undefined}>
                  {mobile && mensagem.role === 'user' && <span className="chatbot-mobile-author">Você</span>}
                  {mobile && mensagem.resposta && mensagem.resposta.metadata.source !== 'platform' && <span className="chatbot-mobile-author">CineData</span>}
                  {mensagem.resposta ? <ChatbotAnswer resposta={mensagem.resposta} isAdmin={isAdmin} isAuthenticated={isAuthenticated} onSessionExpired={onSessionExpired} /> : <p>{mensagem.role === 'assistant' ? textoParaExibicao(mensagem.conteudo) : mensagem.conteudo}</p>}
                </article>
              ))}
              {carregando && (
                <article className="chatbot-message chatbot-message--assistant chatbot-message--loading" aria-label="Chatbot está respondendo">
                  <div className="chatbot-loading-bubble"><span className="chatbot-loading-dots" aria-hidden="true"><i /><i /><i /></span><span key={progresso} className="chatbot-loading-status">{progresso ? textoParaExibicao(progresso) : 'Entendendo sua pergunta…'}</span></div>
                </article>
              )}
              {erro && (mobile && perguntaFalhou ? <MobileRequestState
                title="Não consegui concluir a resposta" text="Sua pergunta foi preservada."
                onRetry={() => void enviar(perguntaFalhou, false)} /> : <div className="chatbot-error-wrap">
                <p className="chatbot-error" role="alert">{textoParaExibicao(erro)}</p>
                {perguntaFalhou && <button className="chatbot-retry" type="button" onClick={() => void enviar(perguntaFalhou, false)}>
                  Tentar novamente
                </button>}
              </div>)}
            </div>
          )}

          {erro && mensagens.length === 0 && (
            <div className="chatbot-error-wrap">
              <p className="chatbot-error" role="alert">{textoParaExibicao(erro)}</p>
            </div>
          )}

          {!abrindoConversa && mensagens.length > 0 && mostrarIrAoFim && (
            <button className="chatbot-jump-to-end" type="button" onClick={() => {
              irAoFim()
              conversa.current?.focus({ preventScroll: true })
            }}>Ir para o fim</button>
          )}

          {salvamentoPendente && (
            <div className="chatbot-error-wrap">
              <p className="chatbot-error" role="status">A resposta ainda não foi salva no histórico.</p>
              <button className="chatbot-retry" type="button" disabled={repetindoSalvamento || abrindoConversa}
                onClick={() => void repetirSalvamento()}>{repetindoSalvamento ? 'Salvando…' : 'Tentar salvar novamente'}</button>
              <button className="chatbot-retry" type="button" disabled={repetindoSalvamento}
                onClick={() => abrirDialogo({ tipo: 'descartar', acao: 'salvamento' })}>Descartar pendência</button>
            </div>
          )}
          {mobile && mensagens.at(-1)?.resposta?.metadata.source === 'platform' &&
            <button type="button" className="chatbot-mobile-help-entry" onClick={() => setAjudaAberta(true)}>Ver perguntas sugeridas</button>}
          {mobileResponseFailed && <button className="button chatbot-mobile-new-question" type="button"
            onClick={novaConversaDaLateral}>Nova pergunta</button>}
          <form className="chatbot-composer" hidden={mobileResponseFailed} onSubmit={enviarFormulario}>
            <textarea
              ref={entrada}
              aria-label="Escreva sua mensagem"
              placeholder={!mobile && modoTemporario ? 'Chat temporário' : 'Pergunte sobre cinema…'}
              value={texto}
              onChange={(event) => setTexto(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void enviar()
                }
              }}
              rows={1}
              maxLength={1000}
              disabled={carregando || abrindoConversa}
            />
            <button type="submit" aria-label="Enviar mensagem" disabled={carregando || abrindoConversa || !!salvamentoPendente || !texto.trim()}>
              <SendIcon />
            </button>
          </form>

          {!abrindoConversa && mensagens.length === 0 && !conversaAtiva && (
            <div className="chatbot-suggestions" aria-label="Sugestões para começar">
              {SUGESTOES.map((pergunta) => (
                <button key={pergunta} type="button" onClick={() => void enviar(pergunta)} disabled={carregando || !!salvamentoPendente || analiseDisponivel === false} title={analiseDisponivel === false ? 'Configure um provedor de IA para consultar os filmes' : pergunta}>
                    {pergunta}
                </button>
              ))}
            </div>
          )}

          {mobile && onOpenAnalytics && <button type="button" className="chatbot-mobile-analytics" onClick={onOpenAnalytics}>Analytics</button>}
          </div>
        </section>
      </div>
      {dialogo && (
        <Dialog title={tituloDialogo} className="chatbot-action-dialog" busy={excluindo || salvandoTitulo} onClose={() => setDialogo(null)}>
          <h2>{tituloDialogo}</h2>
          <form onSubmit={(event) => {
            event.preventDefault()
            setErroDialogo('')
            if (dialogo.tipo === 'excluir') void excluirConversa(dialogo.conversa)
            else if (dialogo.tipo === 'renomear') void salvarTitulo(dialogo.conversa, dialogo.titulo.trim())
            else {
              setDialogo(null)
              if (dialogo.acao === 'nova') iniciarNovaDaLateral()
              else if (dialogo.acao === 'abrir') void abrirConversa(dialogo.id, true)
              else if (dialogo.acao === 'salvamento') setSalvamentoPendente(null)
              else iniciarConversa(!modoTemporario, false)
            }
          }}>
            {dialogo.tipo === 'renomear' ? (
              <label>Nome da conversa
                <input data-initial-focus value={dialogo.titulo} maxLength={120} readOnly={salvandoTitulo}
                  onChange={(event) => setDialogo({ ...dialogo, titulo: event.currentTarget.value })} />
              </label>
            ) : dialogo.tipo === 'excluir' ? (
              <p>Excluir “{dialogo.conversa.titulo}”? Esta ação é permanente.</p>
            ) : (
              <p>{dialogo.acao === 'salvamento' ? 'A resposta pendente deixará de ser enviada ao histórico.'
                : modoTemporario ? 'As mensagens e o rascunho desta conversa temporária serão descartados.'
                : 'O texto ainda não enviado será descartado. As mensagens salvas continuarão no histórico.'}</p>
            )}
            {erroDialogo && <p role="alert">{erroDialogo}</p>}
            <div className="chatbot-dialog-actions">
              <button type="button" data-initial-focus={dialogo.tipo !== 'renomear' ? true : undefined}
                disabled={excluindo || salvandoTitulo} onClick={() => setDialogo(null)}>Cancelar</button>
              <button type="submit" className={dialogo.tipo !== 'renomear' ? 'is-danger' : undefined}
                disabled={excluindo || salvandoTitulo || (dialogo.tipo === 'renomear' && !dialogo.titulo.trim())}>
                {excluindo ? 'Excluindo…' : salvandoTitulo ? 'Salvando…' : dialogo.tipo === 'excluir' ? 'Excluir' : dialogo.tipo === 'renomear' ? 'Salvar' : 'Descartar'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </main>
  )
}
