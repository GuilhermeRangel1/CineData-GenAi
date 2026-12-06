export type PapelPessoa = 'Ator' | 'Diretor' | 'Roteirista'
export type OrdenacaoFilme = 'titulo' | 'ano_lancamento' | 'relevancia'
export type DirecaoOrdenacao = 'asc' | 'desc'

export interface ErroApi {
  codigo: string
  mensagem: string
}

export interface MetadadosGenAi {
  source: 'gold' | 'platform' | 'semantic' | 'mixed'
  query_id: string | null
  metric: string | null
  unit: string | null
  period: string | null
  population: string | null
  limitations: string | null
  columns: string[]
  row_count: number
  truncated: boolean
  tool_calls: number
  cached: boolean
  /** Request ID returned by the authenticated CineData proxy when available. */
  request_id?: string
}

export interface RespostaGenAi {
  status: 'success'
  answer: string
  rows: Array<Record<string, unknown>>
  insights: string[]
  metadata: MetadadosGenAi
}

export interface ProgressoGenAi {
  stage: 'understanding' | 'searching' | 'cache' | 'guide' | 'hybrid' | 'preparing'
  message: string
}

export interface ContextoConversaGenAi {
  question: string
  metric?: string | null
  unit?: string | null
  period?: string | null
  population?: string | null
}

export interface ErroGenAi {
  status: 'clarification' | 'error'
  error: {
    code: string
    message: string
    details: unknown
  }
}

export interface MensagemConversa {
  role: 'user' | 'assistant'
  conteudo: string
}

export interface ConversaResumo {
  id: string
  titulo: string
  created_at: string
  updated_at: string
}

export interface MensagemConversaSalva {
  id: string
  role: 'user' | 'assistant'
  content: string
  response_data: RespostaGenAi | null
  created_at: string
}

export interface ConversaDetalhe extends ConversaResumo {
  mensagens: MensagemConversaSalva[]
}

export interface MetadadosPagina {
  pagina: number
  tamanho_pagina: number
  total_itens: number
  total_paginas: number
}

export interface Pagina<T> {
  itens: T[]
  meta: MetadadosPagina
}

export interface GeneroResumo {
  id: string
  nome: string
}

export interface ProdutoraResumo {
  id: string
  nome: string
}

export interface PessoaResumo {
  id: string
  nome: string
  papel: PapelPessoa
}

export interface AvaliacaoCriacao {
  nota: number
  comentario: string
  visibilidade?: 'publica' | 'privada'
}

export interface AvaliacaoLeitura extends AvaliacaoCriacao {
  id: string
  nome: string
  criada_em: string
}

export interface UsuarioLeitura {
  id: string
  email: string
  nome: string
  role: 'user' | 'admin'
  created_at: string
  avatar_url?: string | null
}

export interface TokenAcesso {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  usuario: UsuarioLeitura
}

export interface DesempenhoFilme {
  orcamento_usd: number | null
  receita_usd: number | null
  lucro_usd: number | null
  orcamento_brl: number | null
  receita_brl: number | null
  lucro_brl: number | null
  popularidade: number | null
  nota_tmdb: number | null
  quantidade_tmdb: number | null
  nota_imdb: number | null
  quantidade_imdb: number | null
}

export interface FilmeCriacao {
  titulo: string
  diretor: string
  ano_lancamento?: number
  generos: string[]
  sinopse?: string
  data_lancamento?: string
  duracao_minutos?: number
  status_filme?: string
  url_poster?: string
  url_backdrop?: string
  url_trailer?: string
  atores?: string[]
  roteiristas?: string[]
  produtoras?: string[]
}

export type FilmeAtualizacao = Partial<
  Pick<FilmeCriacao, 'titulo' | 'diretor' | 'generos' | 'atores' | 'roteiristas' | 'produtoras'>
> & {
  [
    K in
      | 'ano_lancamento'
      | 'sinopse'
      | 'data_lancamento'
      | 'duracao_minutos'
      | 'status_filme'
      | 'url_poster'
      | 'url_backdrop'
      | 'url_trailer'
  ]?: FilmeCriacao[K] | null
}

export interface FilmeResumo {
  id: string
  titulo: string
  ano_lancamento: number | null
  url_poster: string | null
  url_backdrop: string | null
  generos: GeneroResumo[]
  nota_media: number | null
  quantidade_avaliacoes: number
}

export interface FilmeDetalhe extends FilmeResumo {
  data_lancamento: string | null
  duracao_minutos: number | null
  status_filme: string | null
  sinopse: string | null
  url_backdrop: string | null
  url_trailer: string | null
  pessoas: PessoaResumo[]
  produtoras: ProdutoraResumo[]
  desempenho: DesempenhoFilme | null
  avaliacoes: AvaliacaoLeitura[]
}

export interface ConsultaCatalogo {
  busca?: string
  genero?: string
  pessoa?: string
  produtora?: string
  ano_inicial?: number
  ano_final?: number
  duracao_minima?: number
  duracao_maxima?: number
  nota_minima?: number
  pagina?: number
  tamanho_pagina?: number
  ordenar_por?: OrdenacaoFilme
  direcao?: DirecaoOrdenacao
  priorizar_capa?: boolean
  priorizar_trailer?: boolean
  somente_com_trailer?: boolean
}

export interface TmdbResultado {
  id: number
  titulo: string
  titulo_original?: string | null
  ano_lancamento: number | null
  url_poster: string | null
}

export interface TmdbImportacao {
  titulo: string | null
  diretor: string | null
  generos: string[]
  sinopse: string | null
  ano_lancamento: number | null
  data_lancamento: string | null
  url_poster: string | null
  url_backdrop: string | null
  url_trailer: string | null
}

export interface MetricaAnalytics {
  chave: 'filmes' | 'usuarios' | 'avaliacoes' | 'listas' | 'comunidades'
  rotulo: string
  valor: number
  detalhe: string
}

export interface PontoEvolucaoAnalytics {
  data: string
  usuarios: number
  avaliacoes: number
  listas: number
  publicacoes: number
}

export interface GeneroAnalytics {
  nome: string
  quantidade: number
  nota_media: number | null
}

export interface FilmeAnalytics {
  id: string
  titulo: string
  url_poster: string | null
  quantidade_avaliacoes: number
  nota_media: number | null
}

export interface ComunidadeAnalytics {
  id: string
  nome: string
  imagem_url: string | null
  membros: number
  publicacoes: number
  visualizacoes: number
}

export interface ResumoAnalytics {
  periodo_dias: number
  metricas: MetricaAnalytics[]
  evolucao: PontoEvolucaoAnalytics[]
  generos: GeneroAnalytics[]
  filmes_mais_avaliados: FilmeAnalytics[]
  comunidades_em_alta: ComunidadeAnalytics[]
}

export interface ResumoAnalyticsGenAi {
  periodo_dias: 7 | 30 | 90
  metricas: {
    perguntas: number
    chamadas_modelo: number
    latencia: { p50_ms: number | null; p95_ms: number | null; base: number }
    erros: { quantidade: number; taxa: number | null; base: number }
    sucessos: { quantidade: number; taxa: number | null; base: number }
    sem_falhas?: { quantidade: number; taxa: number | null; base: number } | null
    precisao?: { quantidade: number; taxa: number | null; base: number } | null
    concordancia_referencia?: {
      concordantes: number
      divergentes: number
      sem_avaliacao: number
      recuperadas: number
      base: number
    }
    desfechos?: {
      concluidas_sem_falhas: MetricaDesfechoGenAi
      concluidas_com_falhas: MetricaDesfechoGenAi
      sem_resposta: MetricaDesfechoGenAi
      canceladas: MetricaDesfechoGenAi
    }
    pendentes_atrasadas?: { quantidade: number; limite_segundos: number }
    latencia_usuario?: {
      primeiro_progresso: LatenciaGenAi
      resposta_final: LatenciaGenAi
    }
    latencia_cache?: {
      cache: LatenciaComChamadasGenAi
      processamento: LatenciaComChamadasGenAi
    }
    latencia_por_modelo?: Array<{
      provedor: string
      modelo: string
      chamadas: number
      p50_ms: number | null
      p95_ms: number | null
      base: number
    }>
    cache: { acertos: number; taxa: number | null; base: number }
    custo_estimado: {
      valor: number | null
      moeda: string | null
      tentativas_com_custo: number
      tentativas_total: number
    }
  }
  evolucao: Array<{
    data: string
    perguntas: number
    latencia_p95_ms: number | null
    custo_estimado: number | null
    referencia_paga?: number | null
    chamadas_com_referencia?: number
    respostas_com_tempo?: number
    chamadas_modelo?: number | null
    status_chamadas?: Partial<Record<'sucesso' | 'erro' | 'timeout', number>> | null
    total_periodo?: number
    concluidas_sem_falhas?: number
    concluidas_com_falhas?: number
    sem_resposta?: number
    canceladas?: number
    moeda: string | null
  }>
  modelos: Array<{
    provedor: string
    modelo: string
    chamadas: number
    p50_ms: number | null
    p95_ms: number | null
    base: number
    falhas_modelo?: number
    referencia_paga?: number | null
    chamadas_com_referencia?: number
    tokens_entrada: number | null
    tokens_saida: number | null
    tentativas_com_tokens_entrada?: number | null
    tentativas_com_tokens_saida?: number | null
    custo_estimado: number | null
    tentativas_com_custo: number
    tentativas_total: number
    moeda: string | null
  }>
  comparacao_periodo_anterior?: {
    periodo_dias: number
    anterior: { inicio: string; fim: string }
    metricas: {
      perguntas: ComparacaoMetricaGenAi
      sem_resposta: ComparacaoMetricaGenAi
      falhas: ComparacaoMetricaGenAi
      latencia_p95_ms?: ComparacaoMetricaGenAi
      custo_estimado: ComparacaoMetricaGenAi
    }
  }
}

export interface MetricaDesfechoGenAi {
  quantidade: number
  taxa: number | null
  base: number
}

export interface LatenciaGenAi {
  p50_ms: number | null
  p95_ms: number | null
  base: number
}

export interface LatenciaComChamadasGenAi extends LatenciaGenAi {
  chamadas: number
}

export interface ComparacaoMetricaGenAi {
  atual: number | null
  anterior: number | null
  variacao_absoluta: number | null
  variacao_percentual: number | null
}

export type ResultadoPerguntaGenAi = 'com_dados' | 'sem_resultados' | 'pediu_esclarecimento' | 'fora_do_escopo' | 'resposta_de_ajuda' | 'nao_registrado'
export type StatusPerguntaGenAi = 'sucesso' | 'erro' | 'timeout' | 'cancelada' | 'em_andamento' | 'concluida_sem_falhas' | 'concluida_com_falhas'

export interface PerguntaAnalyticsGenAi {
  request_id: string
  iniciada_em: string
  rota: string
  status: StatusPerguntaGenAi
  duracao_ms: number | null
  cache_hit: boolean
  chamadas_modelo: number
  falhas_modelo?: number
  status_chamadas?: Partial<Record<'sucesso' | 'erro' | 'timeout', number>>
  modelos?: string[]
  referencia_paga?: number | null
  chamadas_com_referencia?: number
  resultado?: ResultadoPerguntaGenAi | ResultadoPerguntaGenAi[]
  causa?: string | null
  etapa_falha?: string | null
  provedor_falho?: string | null
  em_andamento?: boolean
  pendente_atrasada?: boolean
  tokens_entrada?: number | null
  tokens_saida?: number | null
  tentativas_com_tokens_entrada?: number | null
  tentativas_com_tokens_saida?: number | null
  custo_estimado: number | null
  moeda: string | null
  tentativas_com_custo: number
  tentativas_total: number
}

export interface PaginaPerguntasAnalyticsGenAi {
  pagina: number
  tamanho_pagina: number
  total: number
  itens: PerguntaAnalyticsGenAi[]
}

export interface DetalhePerguntaAnalyticsGenAi {
  request_id: string
  iniciada_em: string
  finalizada_em: string | null
  rota: string
  status: StatusPerguntaGenAi
  duracao_total_ms: number | null
  cache_hit: boolean
  origem: string | null
  filtros: Record<string, unknown>
  pergunta_referencia?: string | null
  concordancia_referencia?: 'concordante' | 'divergente' | 'sem_avaliacao'
  primeiro_progresso_ms?: number | null
  resposta_final_ms?: number | null
  causa?: string | null
  etapa_falha?: string | null
  provedor_falho?: string | null
  recebeu_resposta?: boolean | null
  resultado?: ResultadoPerguntaGenAi | ResultadoPerguntaGenAi[]
  recuperada?: boolean
  em_andamento?: boolean
  pendente_atrasada?: boolean
  etapas: Array<{ nome: string; duracao_ms: number | null; status: string }>
  tentativas: Array<{
    provedor: string
    modelo: string
    duracao_ms: number
    status: string
    tokens_entrada: number | null
    tokens_saida: number | null
    custo_estimado: number | null
    moeda: string | null
    codigo_erro: string | null
    fallback: boolean
    numero_tentativa?: number
    recuperada?: boolean
  }>
  sql_gerado: string | null
  sql_executado: string | null
  linhas_retornadas: number | null
}

export interface DetalheMinhaRespostaGenAi {
  request_id: string
  duracao_ms: number | null
  origem: string | null
  filtros: Record<string, unknown>
  sql_executado: string | null
  linhas_retornadas: number | null
}

export interface NoMapaGostos {
  id: string
  titulo: string
  ano_lancamento: number | null
  url_poster: string | null
  genero_principal: string | null
  generos: string[]
  nota_usuario: number | null
  tipo: 'avaliado' | 'recomendado'
  afinidade: number | null
}

export interface ArestaMapaGostos {
  origem: string
  destino: string
  peso: number
  explicacao: string
}

export interface MapaGostos {
  nos: NoMapaGostos[]
  arestas: ArestaMapaGostos[]
  total_avaliados: number
  limite_nos: number
  vizinhos_por_filme: number
}


export interface PessoaComunidade {
  id: string
  nome: string
  avatar_url: string | null
}

export interface ContatoAmizade {
  id: string
  nome: string
  avatar_url: string | null
}

export type StatusSolicitacaoAmizade = 'pendente' | 'aceita' | 'bloqueada'

export interface SolicitacaoAmizade {
  id: string
  status: StatusSolicitacaoAmizade
  direcao: 'enviada' | 'recebida'
  pessoa: ContatoAmizade
  criada_em: string
}

export interface ComunidadeLeitura {
  id: string
  nome: string
  descricao: string
  imagem_url: string | null
  quantidade_membros: number
  visualizacoes: number
  criada_em: string
}

export interface ComunidadeCriacao {
  nome: string
  descricao: string
  imagem_url?: string | null
}

export interface ComentarioComunidade {
  id: string
  conteudo: string
  removida_por_moderacao: boolean
  autor: PessoaComunidade
  criado_em: string
}

export type TipoReacao = 'curtir' | 'amei' | 'interessante' | 'nao_curti'

export interface ReacaoComunidade {
  tipo: TipoReacao
  quantidade: number
}

export interface PublicacaoComunidade {
  id: string
  comunidade_id: string
  conteudo: string
  removida_por_moderacao: boolean
  autor: PessoaComunidade
  filme: FilmeResumo | null
  comentarios: ComentarioComunidade[]
  reacoes: ReacaoComunidade[]
  criada_em: string
}

export interface PerfilPublico {
  id: string
  nome: string
  avatar_url: string | null
  quantidade_amigos: number
  avaliacoes: (AvaliacaoLeitura & { filme: FilmeResumo })[]
  quantidade_listas: number
  listas_publicas: { id: string; nome: string; quantidade_filmes: number; filmes: FilmeResumo[] }[]
  comunidades: { id: string; nome: string; descricao: string }[]
}

export interface PerfilProprio {
  id: string
  nome: string
  avatar_url: string | null
  quantidade_amigos: number
  avaliacoes: (AvaliacaoLeitura & { filme: FilmeResumo })[]
  quantidade_listas: number
  listas: {
    id: string
    nome: string
    visibilidade: VisibilidadeLista
    quantidade_filmes: number
    filmes: FilmeResumo[]
  }[]
  comunidades: { id: string; nome: string; descricao: string }[]
}

export type VisibilidadeLista = 'publica' | 'privada'

export interface ListaLeitura {
  id: string
  nome: string
  visibilidade: VisibilidadeLista
  quantidade_filmes: number
  capa_url: string | null
  criada_em: string
}

export interface ListaDetalhe extends ListaLeitura {
  filmes: FilmeResumo[]
}
