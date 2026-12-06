import type {
  AvaliacaoCriacao,
  AvaliacaoLeitura,
  TokenAcesso,
  ErroApi,
  FilmeAtualizacao,
  FilmeCriacao,
  FilmeDetalhe,
  FilmeResumo,
  Pagina,
  UsuarioLeitura,
  ComentarioComunidade,
  ComunidadeCriacao,
  ComunidadeLeitura,
  PessoaComunidade,
  PerfilProprio,
  PerfilPublico,
  PublicacaoComunidade,
  ReacaoComunidade,
  TipoReacao,
  ListaDetalhe,
  ListaLeitura,
  VisibilidadeLista,
  ContatoAmizade,
  SolicitacaoAmizade,
  TmdbImportacao,
  TmdbResultado,
  ResumoAnalytics,
  ResumoAnalyticsGenAi,
  PaginaPerguntasAnalyticsGenAi,
  DetalhePerguntaAnalyticsGenAi,
  DetalheMinhaRespostaGenAi,
  MapaGostos,
  ContextoConversaGenAi,
  ProgressoGenAi,
  RespostaGenAi,
  ConversaDetalhe,
  ConversaResumo,
} from '../types/api'
import { carregarSessao, encerrarSessao, invalidarSessaoSeAtual, obterTokenSessao, salvarSessao } from '../auth/session'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1'
const genAiApiBaseUrl = import.meta.env.VITE_GENAI_API_BASE_URL ?? '/genai/api/v1'
const CACHE_TTL_MS = 60_000
const MAPA_CACHE_TTL_MS = 30_000

type CacheEntry = { expiraEm: number; valor: unknown }
const cacheDeLeitura = new Map<string, CacheEntry>()
const leiturasPendentes = new Map<string, Promise<unknown>>()
const cacheMapaGostos = new Map<string, CacheEntry>()
const mapasPendentes = new Map<string, Promise<MapaGostos>>()
let geracaoCache = 0

export class ErroDaApi extends Error {
  readonly status: number
  readonly codigo: string | null
  constructor(message: string, status: number, codigo: string | null = null) {
    super(message)
    this.status = status
    this.codigo = codigo
  }
}

type ErroApiPayload = Partial<ErroApi> & {
  error?: { code?: string; message?: string }
}

async function obterErroDaResposta(resposta: Response): Promise<ErroDaApi> {
  const erro = (await resposta.json().catch(() => null)) as ErroApiPayload | null
  return new ErroDaApi(
    erro?.error?.message ?? erro?.mensagem ?? 'Não foi possível concluir a operação.',
    resposta.status,
    erro?.error?.code ?? erro?.codigo ?? null,
  )
}

const sessionHeaders = { 'X-CineData-Session': '1' }
let pendingRenewal: Promise<string | null> | undefined

function withSessionLock<T>(action: () => Promise<T>): Promise<T> {
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('cinedata.session', action)
    : action()
}

function renewSession(token: string): Promise<string | null> {
  if (pendingRenewal) return pendingRenewal
  pendingRenewal = withSessionLock(async () => {
    const current = carregarSessao()
    if (!current?.renovavel) return null
    if (current.token !== token) return current.token
    const response = await fetch(`${apiBaseUrl}/auth/renovar`, {
      method: 'POST', credentials: 'include', headers: sessionHeaders,
    })
    if (response.status === 401) {
      invalidarSessaoSeAtual(token)
      return null
    }
    if (!response.ok) throw await obterErroDaResposta(response)
    const refreshed: TokenAcesso = await response.json()
    if (obterTokenSessao() !== token) return null
    if (refreshed.usuario.id !== current.usuario.id) {
      invalidarSessaoSeAtual(token)
      return null
    }
    return salvarSessao(refreshed).token
  }).finally(() => { pendingRenewal = undefined })
  return pendingRenewal
}

export function sairDaSessao(): void {
  const current = carregarSessao()
  encerrarSessao()
  if (current?.renovavel) {
    void withSessionLock(async () => {
      await fetch(`${apiBaseUrl}/auth/sair`, {
        method: 'POST', credentials: 'include', headers: sessionHeaders, keepalive: true,
      })
    }).catch(() => undefined)
  }
}

async function authenticatedFetch(send: (token: string | null) => Promise<Response>, token: string | null): Promise<Response> {
  const accountId = token ? carregarSessao()?.usuario.id : undefined
  const response = await send(token)
  if (response.ok) return response

  const error = await obterErroDaResposta(response)
  if (error.status === 401 && error.codigo === 'TOKEN_INVALIDO' && token) {
    const stored = carregarSessao()
    const renewed = stored?.renovavel && stored.usuario.id === accountId
      ? stored.token !== token ? stored.token : await renewSession(token)
      : null
    if (renewed) {
      const retry = await send(renewed)
      if (retry.ok) return retry
      const retryError = await obterErroDaResposta(retry)
      if (retryError.status === 401 && retryError.codigo === 'TOKEN_INVALIDO') invalidarSessaoSeAtual(renewed)
      throw retryError
    }
    invalidarSessaoSeAtual(token)
  }
  throw error
}

async function requisitar<T>(caminho: string, init?: RequestInit): Promise<T> {
  const authEntry = caminho === '/auth/login' || caminho === '/auth/cadastro'
  const resposta = await authenticatedFetch((token) => fetch(`${apiBaseUrl}${caminho}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  }), authEntry ? null : obterTokenSessao())
  if (resposta.status === 204) return undefined as T
  return resposta.json() as Promise<T>
}

async function requisitarComCache<T>(caminho: string, signal?: AbortSignal): Promise<T> {
  const chave = `${apiBaseUrl}${caminho}`
  const entrada = cacheDeLeitura.get(chave)
  if (entrada && entrada.expiraEm > Date.now()) return entrada.valor as T
  const pendente = leiturasPendentes.get(chave)
  if (pendente) return pendente as Promise<T>
  const geracao = geracaoCache
  const pedido = requisitar<T>(caminho, { signal, cache: 'no-store' }).then((dados) => {
    if (geracao === geracaoCache)
      cacheDeLeitura.set(chave, { expiraEm: Date.now() + CACHE_TTL_MS, valor: dados })
    return dados
  })
  if (signal) return pedido
  const compartilhado = pedido.finally(() => {
    if (leiturasPendentes.get(chave) === compartilhado) leiturasPendentes.delete(chave)
  })
  leiturasPendentes.set(chave, compartilhado)
  return compartilhado
}

export function obterPaginaFilmesEmCache(parametros: URLSearchParams): Pagina<FilmeResumo> | null {
  const chave = `${apiBaseUrl}/filmes?${parametros.toString()}`
  const entrada = cacheDeLeitura.get(chave)
  if (!entrada) return null
  if (entrada.expiraEm <= Date.now()) {
    cacheDeLeitura.delete(chave)
    return null
  }
  return entrada.valor as Pagina<FilmeResumo>
}

function invalidarCacheDeFilmes() {
  geracaoCache += 1
  cacheDeLeitura.clear()
  cacheMapaGostos.clear()
  leiturasPendentes.clear()
  mapasPendentes.clear()
}

/** Uso exclusivo dos testes: cada caso começa sem respostas em memória. */
export function limparCacheDaApiParaTeste() {
  geracaoCache += 1
  cacheDeLeitura.clear()
  leiturasPendentes.clear()
  cacheMapaGostos.clear()
  mapasPendentes.clear()
}

export function registrar(dados: {
  nome: string
  email: string
  senha: string
}): Promise<UsuarioLeitura> {
  return requisitar<UsuarioLeitura>('/auth/cadastro', {
    method: 'POST',
    body: JSON.stringify(dados),
  })
}

export function entrar(dados: { email: string; senha: string }): Promise<TokenAcesso> {
  return withSessionLock(() => requisitar<TokenAcesso>('/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: sessionHeaders,
    body: JSON.stringify(dados),
  }))
}

export function atualizarPerfil(dados: {
  nome?: string
  avatar_url?: string | null
}): Promise<UsuarioLeitura> {
  return requisitar<UsuarioLeitura>('/auth/perfil', {
    method: 'PATCH',
    body: JSON.stringify(dados),
  })
}

export function buscarFilmesTmdb(busca: string): Promise<TmdbResultado[]> {
  return requisitar<TmdbResultado[]>(`/admin/fontes/tmdb/busca?busca=${encodeURIComponent(busca)}`, {
    cache: 'no-store',
  })
}

export function obterFilmeTmdb(id: number): Promise<TmdbImportacao> {
  return requisitar<TmdbImportacao>(`/admin/fontes/tmdb/${id}`, { cache: 'no-store' })
}

export function obterResumoAnalytics(
  periodoDias: number,
  signal?: AbortSignal,
): Promise<ResumoAnalytics> {
  return requisitar<ResumoAnalytics>(`/admin/analytics/resumo?periodo_dias=${periodoDias}`, {
    signal,
    cache: 'no-store',
  })
}

export function obterResumoAnalyticsGenAi(
  periodoDias: 7 | 30 | 90,
  signal?: AbortSignal,
): Promise<ResumoAnalyticsGenAi> {
  return requisitar<ResumoAnalyticsGenAi>(
    `/admin/analytics/genai/resumo?periodo_dias=${periodoDias}`,
    { signal, cache: 'no-store' },
  )
}

export function obterPerguntasAnalyticsGenAi(
  parametros: {
    periodoDias: 7 | 30 | 90
    pagina: number
    tamanhoPagina?: number
    rota?: string
    provedor?: string
    modelo?: string
    status?: string
    cache?: string
    status_chamada?: string
    resultado?: string
    avaliacao?: string
    request_id?: string
  },
  signal?: AbortSignal,
): Promise<PaginaPerguntasAnalyticsGenAi> {
  const consulta = new URLSearchParams({
    periodo_dias: String(parametros.periodoDias),
    pagina: String(parametros.pagina),
    tamanho_pagina: String(parametros.tamanhoPagina ?? 25),
  })
  for (const chave of ['rota', 'provedor', 'modelo', 'status', 'cache', 'status_chamada', 'resultado', 'avaliacao', 'request_id'] as const) {
    const valor = parametros[chave]?.trim()
    if (valor) consulta.set(chave, valor)
  }
  return requisitar<PaginaPerguntasAnalyticsGenAi>(
    `/admin/analytics/genai/perguntas?${consulta.toString()}`,
    { signal, cache: 'no-store' },
  )
}

export function obterDetalhePerguntaAnalyticsGenAi(
  requestId: string,
  signal?: AbortSignal,
): Promise<DetalhePerguntaAnalyticsGenAi> {
  return requisitar<DetalhePerguntaAnalyticsGenAi>(
    `/admin/analytics/genai/perguntas/${encodeURIComponent(requestId)}`,
    { signal, cache: 'no-store' },
  )
}

export function obterDetalheMinhaRespostaGenAi(
  requestId: string,
  signal?: AbortSignal,
): Promise<DetalheMinhaRespostaGenAi> {
  return requisitar<DetalheMinhaRespostaGenAi>(
    `/minha-conta/genai/perguntas/${encodeURIComponent(requestId)}/detalhes`,
    { signal, cache: 'no-store' },
  )
}

export function obterMapaGostos(
  parametros: { limiteNos: number; vizinhosPorFilme: number; busca?: string; excluir?: string[] },
  signal?: AbortSignal,
  forcarAtualizacao = false,
): Promise<MapaGostos> {
  const consulta = new URLSearchParams({
    limite_nos: String(parametros.limiteNos),
    vizinhos_por_filme: String(parametros.vizinhosPorFilme),
  })
  if (parametros.busca?.trim()) consulta.set('busca', parametros.busca.trim())
  parametros.excluir?.forEach((id) => consulta.append('excluir', id))
  const chave = `${carregarSessao()?.usuario.id ?? 'visitante'}:${consulta.toString()}`
  const entrada = cacheMapaGostos.get(chave)
  if (!forcarAtualizacao && entrada && entrada.expiraEm > Date.now())
    return Promise.resolve(entrada.valor as MapaGostos)
  const pendente = mapasPendentes.get(chave)
  if (!forcarAtualizacao && pendente) return pendente
  const geracao = geracaoCache
  const request = requisitar<MapaGostos>(`/mapa-de-gostos?${consulta.toString()}`, {
    signal,
    cache: 'no-store',
  })
  const promise = request.then((mapa) => {
    if (geracao === geracaoCache)
      cacheMapaGostos.set(chave, { valor: mapa, expiraEm: Date.now() + MAPA_CACHE_TTL_MS })
    return mapa
  }).finally(() => {
    if (mapasPendentes.get(chave) === promise) mapasPendentes.delete(chave)
  })
  mapasPendentes.set(chave, promise)
  return promise
}

export function obterMapaGostosEmCache(
  parametros: { limiteNos: number; vizinhosPorFilme: number; excluir?: string[] },
): MapaGostos | null {
  const consulta = new URLSearchParams({
    limite_nos: String(parametros.limiteNos),
    vizinhos_por_filme: String(parametros.vizinhosPorFilme),
  })
  parametros.excluir?.forEach((id) => consulta.append('excluir', id))
  const entrada = cacheMapaGostos.get(`${carregarSessao()?.usuario.id ?? 'visitante'}:${consulta.toString()}`)
  return entrada && entrada.expiraEm > Date.now() ? entrada.valor as MapaGostos : null
}

type EventoGenAi =
  | ({ type: 'progress'; request_id?: string } & ProgressoGenAi)
  | { type: 'result'; request_id?: string; data: RespostaGenAi }
  | { type: 'error'; request_id?: string; status?: number; error?: { code?: string; message?: string } }

export async function obterCapacidadesGenAi(): Promise<{ analytics_available: boolean }> {
  const resposta = await fetch(`${genAiApiBaseUrl}/capabilities`, { cache: 'no-store' })
  if (!resposta.ok) throw await obterErroDaResposta(resposta)
  const dados = await resposta.json() as { analytics_available?: unknown }
  if (typeof dados.analytics_available !== 'boolean') {
    throw new ErroDaApi('Não foi possível verificar a configuração do chatbot.', 502)
  }
  return { analytics_available: dados.analytics_available }
}

export async function perguntarGenAi(
  pergunta: string,
  contexto: ContextoConversaGenAi[] = [],
  conversationId?: string,
  onProgress?: (progress: ProgressoGenAi) => void,
): Promise<RespostaGenAi> {
  let resposta: Response
  const sessao = carregarSessao()
  const autenticado = Boolean(sessao?.token)
  const caminho = autenticado
    ? `${apiBaseUrl}/minha-conta/genai/perguntas/stream`
    : `${genAiApiBaseUrl}/questions/stream`
  try {
    resposta = await authenticatedFetch((token) => fetch(caminho, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/x-ndjson',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ question: pergunta, context: contexto, conversation_id: conversationId }),
    }), sessao?.token ?? null)
  } catch (failure) {
    if (failure instanceof ErroDaApi) throw failure
    throw new ErroDaApi(
      'Não consegui conectar ao chatbot. Verifique se o serviço está disponível e tente novamente.',
      0,
      'network_error',
    )
  }

  if (!resposta.headers.get('content-type')?.includes('application/x-ndjson')) {
    return resposta.json() as Promise<RespostaGenAi>
  }
  if (!resposta.body) throw new ErroDaApi('O chatbot encerrou a resposta antes de concluir.', 0, 'stream_error')

  const reader = resposta.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let resultado: RespostaGenAi | null = null

  const processarLinha = (linha: string) => {
    if (!linha.trim()) return
    const evento = JSON.parse(linha) as EventoGenAi
    if (evento.type === 'progress') onProgress?.({ stage: evento.stage, message: evento.message })
    if (evento.type === 'result') resultado = evento.data
    if (evento.type === 'error') {
      throw new ErroDaApi(
        evento.error?.message ?? 'Não foi possível concluir a pergunta.',
        evento.status ?? 500,
        evento.error?.code ?? null,
      )
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const linhas = buffer.split('\n')
      buffer = linhas.pop() ?? ''
      linhas.forEach(processarLinha)
      if (done) break
    }
    processarLinha(buffer)
  } catch (error) {
    if (error instanceof ErroDaApi) throw error
    if (error instanceof SyntaxError)
      throw new ErroDaApi('O chatbot enviou uma resposta inválida. Tente novamente.', 0, 'stream_error')
    throw new ErroDaApi('A conexão com o chatbot foi interrompida. Tente novamente.', 0, 'network_error')
  } finally {
    reader.releaseLock()
  }
  if (!resultado) throw new ErroDaApi('O chatbot encerrou a resposta antes de concluir.', 0, 'stream_error')
  const respostaFinal = resultado as RespostaGenAi
  if (!autenticado && respostaFinal.metadata.request_id) {
    respostaFinal.metadata = { ...respostaFinal.metadata, request_id: undefined }
  }
  return respostaFinal
}

export function listarConversas(signal?: AbortSignal): Promise<ConversaResumo[]> {
  return requisitar<ConversaResumo[]>('/minha-conta/conversas', { signal, cache: 'no-store' })
}

export function criarConversa(titulo: string, operacaoId?: string): Promise<ConversaDetalhe> {
  return requisitar<ConversaDetalhe>('/minha-conta/conversas', {
    method: 'POST', body: JSON.stringify({ titulo, operacao_id: operacaoId }),
  })
}

export function obterConversa(id: string): Promise<ConversaDetalhe> {
  return requisitar<ConversaDetalhe>(`/minha-conta/conversas/${encodeURIComponent(id)}`, { cache: 'no-store' })
}

export function renomearConversa(id: string, titulo: string): Promise<ConversaResumo> {
  return requisitar<ConversaResumo>(`/minha-conta/conversas/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: JSON.stringify({ titulo }),
  })
}

export function removerConversa(id: string): Promise<void> {
  return requisitar<void>(`/minha-conta/conversas/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function anexarMensagensConversa(
  id: string,
  mensagens: Array<{ role: 'user' | 'assistant'; content: string; response_data?: RespostaGenAi }>,
  operacaoId?: string,
): Promise<ConversaDetalhe> {
  return requisitar<ConversaDetalhe>(`/minha-conta/conversas/${encodeURIComponent(id)}/mensagens`, {
    method: 'POST', body: JSON.stringify({ mensagens, operacao_id: operacaoId }),
  })
}

export function listarFilmes(
  parametros: URLSearchParams,
  signal?: AbortSignal,
): Promise<Pagina<FilmeResumo>> {
  return requisitarComCache(`/filmes?${parametros.toString()}`, signal)
}

export function obterFilme(id: string, signal?: AbortSignal): Promise<FilmeDetalhe> {
  return requisitarComCache(`/filmes/${encodeURIComponent(id)}`, signal)
}

export async function criarFilme(dados: FilmeCriacao): Promise<FilmeDetalhe> {
  const filme = await requisitar<FilmeDetalhe>('/filmes', {
    method: 'POST',
    body: JSON.stringify(dados),
  })
  invalidarCacheDeFilmes()
  return filme
}

export async function atualizarFilme(id: string, dados: FilmeAtualizacao): Promise<FilmeDetalhe> {
  const filme = await requisitar<FilmeDetalhe>(`/filmes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(dados),
  })
  invalidarCacheDeFilmes()
  return filme
}

export async function removerFilme(id: string): Promise<void> {
  await requisitar<void>(`/filmes/${encodeURIComponent(id)}`, { method: 'DELETE' })
  invalidarCacheDeFilmes()
}

export async function criarAvaliacao(
  id: string,
  dados: AvaliacaoCriacao,
): Promise<AvaliacaoLeitura> {
  const avaliacao = await requisitar<AvaliacaoLeitura>(
    `/filmes/${encodeURIComponent(id)}/avaliacoes`,
    {
    method: 'POST',
    body: JSON.stringify(dados),
    },
  )
  invalidarCacheDeFilmes()
  return avaliacao
}

export function obterMinhaAvaliacao(
  id: string,
  signal?: AbortSignal,
): Promise<AvaliacaoLeitura | null> {
  return requisitar<AvaliacaoLeitura | null>(`/filmes/${encodeURIComponent(id)}/minha-avaliacao`, {
    signal,
    cache: 'no-store',
  })
}

export async function removerMinhaAvaliacao(id: string): Promise<void> {
  await requisitar<void>(`/filmes/${encodeURIComponent(id)}/minha-avaliacao`, {
    method: 'DELETE',
  })
  invalidarCacheDeFilmes()
}

export function obterTrailerFilme(id: string, signal?: AbortSignal): Promise<{ url_trailer: string | null }> {
  return requisitarComCache(`/filmes/${encodeURIComponent(id)}/trailer`, signal)
}

export function listarComunidades(signal?: AbortSignal): Promise<ComunidadeLeitura[]> {
  return requisitar<ComunidadeLeitura[]>('/comunidades', { signal, cache: 'no-store' })
}

export function registrarVisualizacaoComunidade(id: string): Promise<ComunidadeLeitura> {
  return requisitar<ComunidadeLeitura>(`/comunidades/${encodeURIComponent(id)}/visualizacoes`, { method: 'POST' })
}

export function obterPerfilPublico(id: string, signal?: AbortSignal): Promise<PerfilPublico> {
  return requisitar<PerfilPublico>(`/perfis/${encodeURIComponent(id)}`, { signal })
}

export function listarListasPublicasDoPerfil(id: string, pagina: number, signal: AbortSignal) {
  return requisitar<PerfilPublico['listas_publicas']>(`/perfis/${encodeURIComponent(id)}/listas?pagina=${pagina}`, { signal })
}

export function obterUsuarioDaSessao(signal?: AbortSignal): Promise<UsuarioLeitura> {
  return requisitar<UsuarioLeitura>('/auth/sessao', { signal, cache: 'no-store' })
}

export function obterPerfilProprio(signal?: AbortSignal): Promise<PerfilProprio> {
  return requisitar<PerfilProprio>('/auth/perfil', { signal, cache: 'no-store' })
}

export function criarComunidade(dados: ComunidadeCriacao): Promise<ComunidadeLeitura> {
  return requisitar<ComunidadeLeitura>('/comunidades', {
    method: 'POST',
    body: JSON.stringify(dados),
  })
}

export function atualizarComunidade(
  id: string,
  dados: Partial<ComunidadeCriacao>,
): Promise<ComunidadeLeitura> {
  return requisitar<ComunidadeLeitura>(`/comunidades/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(dados),
  })
}

export function removerComunidade(id: string): Promise<void> {
  return requisitar<void>(`/comunidades/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listarMembrosComunidade(
  id: string,
  signal?: AbortSignal,
): Promise<PessoaComunidade[]> {
  return requisitar<PessoaComunidade[]>(`/comunidades/${encodeURIComponent(id)}/membros`, {
    signal,
    cache: 'no-store',
  })
}

export function entrarNaComunidade(id: string): Promise<void> {
  return requisitar<void>(`/comunidades/${encodeURIComponent(id)}/participacao`, {
    method: 'POST',
  })
}

export function sairDaComunidade(id: string): Promise<void> {
  return requisitar<void>(`/comunidades/${encodeURIComponent(id)}/participacao`, {
    method: 'DELETE',
  })
}

export function listarPublicacoesComunidade(
  id: string,
  signal?: AbortSignal,
): Promise<PublicacaoComunidade[]> {
  return requisitar<PublicacaoComunidade[]>(
    `/comunidades/${encodeURIComponent(id)}/publicacoes`,
    { signal, cache: 'no-store' },
  )
}

export function criarPublicacaoComunidade(
  id: string,
  dados: { conteudo: string; movie_id?: string },
): Promise<PublicacaoComunidade> {
  return requisitar<PublicacaoComunidade>(
    `/comunidades/${encodeURIComponent(id)}/publicacoes`,
    { method: 'POST', body: JSON.stringify(dados) },
  )
}

export function comentarPublicacao(
  id: string,
  conteudo: string,
): Promise<ComentarioComunidade> {
  return requisitar<ComentarioComunidade>(
    `/comunidades/publicacoes/${encodeURIComponent(id)}/comentarios`,
    { method: 'POST', body: JSON.stringify({ conteudo }) },
  )
}

export function removerPublicacaoComunidade(id: string): Promise<void> {
  return requisitar<void>(`/comunidades/publicacoes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function removerComentarioComunidade(id: string): Promise<void> {
  return requisitar<void>(`/comunidades/comentarios/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function reagirPublicacao(
  id: string,
  tipo: TipoReacao,
): Promise<ReacaoComunidade[]> {
  return requisitar<ReacaoComunidade[]>(
    `/comunidades/publicacoes/${encodeURIComponent(id)}/reacoes`,
    { method: 'POST', body: JSON.stringify({ tipo }) },
  )
}

export function removerReacaoPublicacao(id: string): Promise<void> {
  return requisitar<void>(`/comunidades/publicacoes/${encodeURIComponent(id)}/reacoes`, {
    method: 'DELETE',
  })
}

export function listarAmigos(signal?: AbortSignal): Promise<ContatoAmizade[]> {
  return requisitar<ContatoAmizade[]>('/minha-conta/amigos', { signal, cache: 'no-store' })
}

export function listarSolicitacoesAmizade(signal?: AbortSignal): Promise<SolicitacaoAmizade[]> {
  return requisitar<SolicitacaoAmizade[]>('/minha-conta/amigos/solicitacoes', { signal, cache: 'no-store' })
}

export function pesquisarPessoas(busca: string, signal?: AbortSignal): Promise<ContatoAmizade[]> {
  return requisitar<ContatoAmizade[]>(`/minha-conta/amigos/pesquisa?busca=${encodeURIComponent(busca)}`, { signal, cache: 'no-store' })
}

export function enviarSolicitacaoAmizade(usuarioId: string): Promise<SolicitacaoAmizade> {
  return requisitar<SolicitacaoAmizade>(`/minha-conta/amigos/solicitacoes/${encodeURIComponent(usuarioId)}`, { method: 'POST' })
}

export function responderSolicitacaoAmizade(
  solicitacaoId: string,
  acao: 'aceitar' | 'bloquear',
): Promise<SolicitacaoAmizade> {
  return requisitar<SolicitacaoAmizade>(`/minha-conta/amigos/solicitacoes/${encodeURIComponent(solicitacaoId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ acao }),
  })
}

export function removerAmigo(usuarioId: string): Promise<void> {
  return requisitar<void>(`/minha-conta/amigos/${encodeURIComponent(usuarioId)}`, { method: 'DELETE' })
}

export function listarListas(signal?: AbortSignal): Promise<ListaLeitura[]> {
  return requisitar<ListaLeitura[]>('/minha-conta/listas', { signal, cache: 'no-store' })
}

export function obterLista(id: string, signal?: AbortSignal): Promise<ListaDetalhe> {
  return requisitar<ListaDetalhe>(`/minha-conta/listas/${encodeURIComponent(id)}`, { signal, cache: 'no-store' })
}

export function criarLista(dados: { nome: string; visibilidade: VisibilidadeLista }): Promise<ListaLeitura> {
  return requisitar<ListaLeitura>('/minha-conta/listas', { method: 'POST', body: JSON.stringify(dados) })
}

export function atualizarLista(id: string, dados: { nome?: string; visibilidade?: VisibilidadeLista }): Promise<ListaLeitura> {
  return requisitar<ListaLeitura>(`/minha-conta/listas/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(dados) })
}

export function removerLista(id: string): Promise<void> {
  return requisitar<void>(`/minha-conta/listas/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function adicionarFilmeALista(listaId: string, filmeId: string): Promise<ListaDetalhe> {
  return requisitar<ListaDetalhe>(`/minha-conta/listas/${encodeURIComponent(listaId)}/filmes/${encodeURIComponent(filmeId)}`, { method: 'POST' })
}

export function removerFilmeDaLista(listaId: string, filmeId: string): Promise<void> {
  return requisitar<void>(`/minha-conta/listas/${encodeURIComponent(listaId)}/filmes/${encodeURIComponent(filmeId)}`, { method: 'DELETE' })
}

export function listarAssistirDepois(signal?: AbortSignal): Promise<FilmeResumo[]> {
  return requisitar<FilmeResumo[]>('/minha-conta/assistir-depois', { signal, cache: 'no-store' })
}

export function adicionarAssistirDepois(filmeId: string): Promise<void> {
  return requisitar<void>(`/minha-conta/assistir-depois/${encodeURIComponent(filmeId)}`, { method: 'PUT' })
}

export function removerAssistirDepois(filmeId: string): Promise<void> {
  return requisitar<void>(`/minha-conta/assistir-depois/${encodeURIComponent(filmeId)}`, { method: 'DELETE' })
}

export function listarFilmesAvaliados(signal?: AbortSignal): Promise<FilmeResumo[]> {
  return requisitar<FilmeResumo[]>('/minha-conta/filmes-avaliados', { signal, cache: 'no-store' })
}
