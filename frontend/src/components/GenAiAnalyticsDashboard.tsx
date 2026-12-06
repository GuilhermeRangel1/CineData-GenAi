import { MobileRequestState } from './MobileRequestState'
import { useCatalogMobile } from '../hooks/useCatalogMobile'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ErroDaApi,
  obterDetalhePerguntaAnalyticsGenAi,
  obterPerguntasAnalyticsGenAi,
  obterResumoAnalyticsGenAi,
} from '../api/client'
import type {
  DetalhePerguntaAnalyticsGenAi,
  PaginaPerguntasAnalyticsGenAi,
  PerguntaAnalyticsGenAi,
  ResumoAnalyticsGenAi,
  StatusPerguntaGenAi,
} from '../types/api'
import { Dialog } from './Dialog'
import { demoAnalytics } from '../data/demoAnalytics'
import './GenAiAnalyticsDashboard.css'

type Periodo = 7 | 30 | 90
type MetricaGrafico = 'perguntas' | 'latencia_p95_ms' | 'custo_estimado' | 'desfechos'
type MetricaLinhaGrafico = Exclude<MetricaGrafico, 'desfechos'>
type Filtros = { avaliacao: string; cache: string; provedor: string; modelo: string; status: string; status_chamada: string; resultado: string }
const EMPTY_FILTERS: Filtros = { avaliacao: '', cache: '', provedor: '', modelo: '', status: '', status_chamada: '', resultado: '' }
type AsyncValue<T> = { key: string | null; data: T | null; error: string }

const PAGE_SIZE = 5
const EMPTY_HISTORY: PerguntaAnalyticsGenAi[] = []
const FORMAT_NUMBER = new Intl.NumberFormat('pt-BR')
const FORMAT_DATE = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })
const FORMAT_DATE_TIME = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})
const STATUS_LABEL: Record<StatusPerguntaGenAi, string> = {
  sucesso: 'Sucesso',
  erro: 'Erro',
  timeout: 'Tempo esgotado',
  cancelada: 'Cancelada',
  em_andamento: 'Em andamento',
  concluida_sem_falhas: 'Concluída sem falhas',
  concluida_com_falhas: 'Concluída com falhas',
}

export function GenAiAnalyticsDashboard({
  periodo,
  onSessionExpired,
  demo = false,
}: {
  periodo: Periodo
  onSessionExpired?: () => void
  demo?: boolean
}) {
  const [compact, setCompact] = useState(() => window.matchMedia?.('(max-width: 359px)').matches ?? false)
  useEffect(() => {
    const viewport = window.matchMedia?.('(max-width: 359px)')
    if (!viewport) return
    const update = () => setCompact(viewport.matches)
    viewport.addEventListener?.('change', update)
    return () => viewport.removeEventListener?.('change', update)
  }, [])
  const [summaryState, setSummaryState] = useState<AsyncValue<ResumoAnalyticsGenAi>>({ key: null, data: null, error: '' })
  const [historyState, setHistoryState] = useState<AsyncValue<PaginaPerguntasAnalyticsGenAi> & { filterKey: string | null }>({ key: null, filterKey: null, data: null, error: '' })
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState<Filtros>(EMPTY_FILTERS)
  const [requestIdInput, setRequestIdInput] = useState('')
  const [requestIdLookup, setRequestIdLookup] = useState('')
  const [chartMetric, setChartMetric] = useState<MetricaGrafico>('perguntas')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const summaryKey = `${periodo}:${retry}`
  const filterKey = JSON.stringify({ periodo, filters, requestIdLookup })
  const historyKey = JSON.stringify({ periodo, page, filters, requestIdLookup, retry })
  const summaryLoading = summaryState.key !== summaryKey
  const summary = summaryLoading ? null : summaryState.data
  const summaryError = summaryLoading ? '' : summaryState.error
  const historyLoading = historyState.key !== historyKey
  const historyData = historyState.filterKey === filterKey ? historyState.data : null
  const loadedHistory = historyData?.itens ?? EMPTY_HISTORY
  const history = page === 1 && loadedHistory.length > PAGE_SIZE
    ? loadedHistory.slice(0, PAGE_SIZE) : loadedHistory
  const total = historyData?.total ?? 0
  const historyError = historyLoading ? '' : historyState.error

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const load = demo ? demoAnalytics.summary : obterResumoAnalyticsGenAi
    void load(periodo, controller.signal)
      .then((data) => { if (active) setSummaryState({ key: summaryKey, data, error: '' }) })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        setSummaryState({ key: summaryKey, data: null, error: messageForError(error, onSessionExpired) })
      })
    return () => { active = false; controller.abort() }
  }, [demo, periodo, retry, summaryKey, onSessionExpired])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const load = demo ? demoAnalytics.history : obterPerguntasAnalyticsGenAi
    void load({
      periodoDias: periodo,
      pagina: page,
      tamanhoPagina: PAGE_SIZE,
      ...(requestIdLookup ? { request_id: requestIdLookup } : filters),
    }, controller.signal)
      .then((result) => {
        if (!active) return
        setHistoryState((previous) => {
          const oldItems = page > 1 && previous.filterKey === filterKey ? previous.data?.itens ?? [] : []
          const items = new Map([...oldItems, ...result.itens].map((item) => [item.request_id, item]))
          return { key: historyKey, filterKey, data: { ...result, itens: [...items.values()] }, error: '' }
        })
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        const message = messageForError(error, onSessionExpired)
        setHistoryState((previous) => ({
          key: historyKey, filterKey,
          data: previous.filterKey === filterKey ? previous.data : null,
          error: message,
        }))
      })
    return () => { active = false; controller.abort() }
  }, [demo, periodo, page, filters, requestIdLookup, retry, filterKey, historyKey, onSessionExpired])

  const models = useMemo(() => summary?.modelos ?? [], [summary])
  const modelOptions = [...new Set(models.filter((item) => !filters.provedor || item.provedor === filters.provedor).map((item) => item.modelo))]
  const hasMore = page * PAGE_SIZE < total
  const updateFilter = (key: keyof Filtros, value: string) => {
    setPage(1)
    setFilters((current) => {
      const next = { ...current, [key]: value }
      if (key === 'cache' && value === 'sim') {
        return { ...next, provedor: '', modelo: '', status_chamada: '' }
      }
      if (key === 'provedor' && value && !models.some((item) => item.provedor === value && item.modelo === current.modelo)) {
        return { ...next, modelo: '' }
      }
      return next
    })
  }
  const retryAll = () => setRetry((value) => value + 1)
  const searchRequestId = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const requestId = requestIdInput.trim()
    if (requestId) { setPage(1); setRequestIdLookup(requestId) }
  }
  const clearRequestIdLookup = () => { setRequestIdLookup(''); setRequestIdInput(''); setPage(1) }
  const clearHistoryFilters = () => {
    clearRequestIdLookup()
    setFilters(EMPTY_FILTERS)
    setPage(1)
  }
  const filterByStatus = (status: string) => {
    clearRequestIdLookup()
    setFilters({ ...EMPTY_FILTERS, status })
    document.getElementById('genai-history-title')?.focus()
  }
  const filterByModelFailures = (provider: string, model: string) => {
    clearRequestIdLookup()
    setFilters({ ...EMPTY_FILTERS, provedor: provider, modelo: model, status_chamada: 'falha' })
    setPage(1)
    document.getElementById('genai-history-title')?.focus()
  }

  const mobile = useCatalogMobile()
  const [mobileLookupOpen, setMobileLookupOpen] = useState(false)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  return (
    <div className="genai-analytics" aria-label="Painel de uso do Chatbot">
      <section className="genai-metrics" aria-label="Resumo do Chatbot">
        <h2 className="analytics-mobile-label">Resumo do Chatbot</h2>
        {summaryLoading ? <MetricSkeletons /> : mobile && summaryError ? (
          <MobileRequestState title="Telemetria indisponível" text="Não foi possível consultar os indicadores agora." onRetry={retryAll} />
        ) : summaryError ? (
          <div className="genai-state genai-state--error" role="alert">
            <h2>Não foi possível carregar o resumo.</h2><p>{summaryError}</p>
            <button type="button" className="button button-outline" onClick={retryAll}>Tentar novamente</button>
          </div>
        ) : summary ? compact ? (
          <div className="genai-summary-compact">
            <strong>{FORMAT_NUMBER.format(summary.metricas.perguntas)} {summary.metricas.perguntas === 1 ? 'pergunta' : 'perguntas'}</strong>
            <p>{FORMAT_NUMBER.format(summary.metricas.cache.acertos)} {summary.metricas.cache.acertos === 1 ? 'atendida pelo cache' : 'atendidas pelo cache'}</p>
            <p>{FORMAT_NUMBER.format(summary.metricas.chamadas_modelo)} {summary.metricas.chamadas_modelo === 1 ? 'chamada ao modelo' : 'chamadas ao modelo'}</p>
          </div>
        ) : <SummaryMetrics summary={summary} /> : null}
      </section>

      {summary && !summaryLoading && <DiagnosticSummary summary={summary} onFilterStatus={filterByStatus} />}

      <section className="analytics-chart-panel genai-trend-panel" aria-labelledby="genai-trend-title">
        <div className="analytics-section-heading genai-panel-heading">
          <div><p className="eyebrow">USO DO MODELO</p><h2 id="genai-trend-title">Evolução diária</h2></div>
          <span>Últimos {periodo} dias · mesmo recorte do histórico</span>
        </div>
        <div className="genai-chart-controls" role="group" aria-label="Métrica do gráfico">
          <button type="button" aria-pressed={chartMetric === 'perguntas'} onClick={() => setChartMetric('perguntas')}>Perguntas</button>
          <button type="button" aria-pressed={chartMetric === 'latencia_p95_ms'} onClick={() => setChartMetric('latencia_p95_ms')}>{chartTitle('latencia_p95_ms')}</button>
          <button type="button" aria-pressed={chartMetric === 'custo_estimado'} onClick={() => setChartMetric('custo_estimado')}>{chartTitle('custo_estimado')}</button>
          <button type="button" aria-pressed={chartMetric === 'desfechos'} onClick={() => setChartMetric('desfechos')}>Desfechos</button>
        </div>
        {summaryLoading ? <div className="genai-chart-skeleton" aria-label="Carregando evolução" /> : summaryError ? (
          <p className="genai-muted">A evolução estará disponível quando o resumo carregar.</p>
        ) : summary?.evolucao.length ? (
          chartMetric === 'desfechos' ? <OutcomeDailyChart summary={summary} /> : <DailyChart key={chartMetric} summary={summary} metric={chartMetric} />
        ) : <p className="genai-empty">Não há perguntas neste período.</p>}
      </section>

      {compact && summary && <details className="genai-more-metrics">
        <summary>Ver todos os indicadores</summary>
        <SummaryMetrics summary={summary} />
      </details>}

      <section className="analytics-panel genai-models-panel" aria-labelledby="genai-models-title">
        <div className="analytics-section-heading genai-panel-heading">
          <div><p className="eyebrow">CONSUMO POR PROVEDOR</p><h2 id="genai-models-title">Uso por modelo</h2></div>
        </div>
        {summaryLoading ? <div className="genai-table-skeleton" aria-label="Carregando modelos" /> : summaryError ? (
          <p className="genai-muted">O consumo por modelo estará disponível quando o resumo carregar.</p>
        ) : models.length ? (
          <div className="genai-table-scroll">
            <table className="genai-table">
              <caption>Os tempos consideram as tentativas com duração registrada.</caption>
              <thead><tr><th scope="col">Provedor e modelo</th><th scope="col">Chamadas</th><th scope="col">Mediana</th><th scope="col">Tempo (95%)</th><th scope="col">Tokens de entrada</th><th scope="col">Tokens de saída</th><th scope="col">Estimativa no plano pago</th></tr></thead>
              <tbody>{models.map((model) => {
                const timing = summary?.metricas.latencia_por_modelo?.find((entry) => entry.provedor === model.provedor && entry.modelo === model.modelo)
                return (
                <tr key={`${model.provedor}-${model.modelo}`}>
                  <td><strong className="genai-model-name genai-wrap-value">{model.modelo}</strong><small>{model.provedor}</small></td>
                  <td>{FORMAT_NUMBER.format(model.chamadas)}<AttemptFailureNote failures={model.falhas_modelo} onClick={() => filterByModelFailures(model.provedor, model.modelo)} /></td>
                  <td>{formatDuration(timing?.p50_ms ?? null)}{timing && timing.base !== model.chamadas && <small>{timing.base} de {model.chamadas} chamadas medidas</small>}</td>
                  <td>{formatDuration(timing?.p95_ms ?? null)}</td>
                  <td><TokenUsage value={model.tokens_entrada} known={model.tentativas_com_tokens_entrada} total={model.chamadas} /></td>
                  <td><TokenUsage value={model.tokens_saida} known={model.tentativas_com_tokens_saida} total={model.chamadas} /></td>
                  <td><PaidEstimate value={model.referencia_paga} known={model.chamadas_com_referencia} total={model.chamadas} /></td>
                </tr>
              )})}</tbody>
            </table>
          </div>
        ) : <p className="genai-empty">Nenhuma chamada ao modelo neste período.</p>}
      </section>

      <section className="analytics-panel genai-history-panel" aria-labelledby="genai-history-title">
        <div className="genai-history-heading">
          <div><p className="eyebrow">RASTREAMENTO</p><h2 id="genai-history-title" tabIndex={-1}>Histórico de perguntas</h2></div>
          <div className="genai-history-actions"><span>{FORMAT_NUMBER.format(total)} {total === 1 ? 'registro' : 'registros'}{history.length > 0 && history.length < total ? ` · ${FORMAT_NUMBER.format(history.length)} exibidos` : ' · mais recentes primeiro'}</span>{(hasFilters(filters) || requestIdLookup) && <button type="button" className="button button-outline" onClick={clearHistoryFilters}>Limpar filtros</button>}</div>
        </div>
        {mobile && <button type="button" className="button analytics-history-disclosure"
          aria-controls="genai-request-search" aria-expanded={mobileLookupOpen}
          onClick={() => setMobileLookupOpen((open) => !open)}>Buscar pelo ID da resposta</button>}
        <form id="genai-request-search" className="genai-request-search"
          hidden={mobile && !mobileLookupOpen} onSubmit={searchRequestId}>
          <label htmlFor="genai-request-id-search">Buscar pelo ID da resposta</label>
          <div><input id="genai-request-id-search" value={requestIdInput} onChange={(event) => setRequestIdInput(event.target.value)} placeholder="Cole o ID UUID" /><button className="button button-outline" type="submit" disabled={!requestIdInput.trim()}>Buscar</button></div>
          <small>Busca exata em todo o período, sem aplicar os filtros abaixo.</small>
        </form>
        {requestIdLookup && <div className="genai-lookup-banner" role="status"><span>Busca exata por ID · período e filtros abaixo estão ignorados.</span><button type="button" className="button button-outline" onClick={clearRequestIdLookup}>Limpar busca</button></div>}
        {mobile && <button type="button" className="button analytics-history-disclosure"
          aria-controls="genai-history-filters" aria-expanded={mobileFiltersOpen}
          onClick={() => setMobileFiltersOpen((open) => !open)}>Filtros do histórico</button>}
        <fieldset id="genai-history-filters" className="genai-filter-fieldset"
          hidden={mobile && !mobileFiltersOpen} disabled={Boolean(requestIdLookup)}>
        <legend className="sr-only">Filtros do histórico</legend>
        <div className="genai-filters" aria-label="Filtros do histórico">
          <label>Modelo<select disabled={filters.cache === 'sim'} value={filters.modelo} onChange={(event) => updateFilter('modelo', event.target.value)}><option value="">Todos</option>{modelOptions.map((model) => <option key={model} value={model}>{model}</option>)}</select></label>
          <label>Status da pergunta<select value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}><option value="">Todos</option><option value="concluida_sem_falhas">Concluída sem falhas</option><option value="concluida_com_falhas">Concluída com falhas</option><option value="sem_resposta">Sem resposta (erro ou timeout)</option><option value="erro">Erro</option><option value="timeout">Tempo esgotado</option><option value="cancelada">Cancelada</option></select></label>
          <label>Status das chamadas<select disabled={filters.cache === 'sim'} value={filters.status_chamada} onChange={(event) => updateFilter('status_chamada', event.target.value)}><option value="">Todos</option><option value="sucesso">Com sucesso</option><option value="falha">Com falha (erro ou timeout)</option><option value="erro">Com erro</option><option value="timeout">Com tempo esgotado</option></select></label>
          <label>Cache<select value={filters.cache} onChange={(event) => updateFilter('cache', event.target.value)}><option value="">Todos</option><option value="sim">Atendida pelo cache</option><option value="nao">Sem uso do cache</option></select></label>
          <label>Provedor<select disabled={filters.cache === 'sim'} value={filters.provedor} onChange={(event) => updateFilter('provedor', event.target.value)}><option value="">Todos</option>{[...new Set(models.map((item) => item.provedor))].map((provider) => <option key={provider} value={provider}>{provider}</option>)}</select></label>
          <label>Avaliação de referência<select value={filters.avaliacao} onChange={(event) => updateFilter('avaliacao', event.target.value)}><option value="">Todas</option><option value="avaliada">Avaliadas</option><option value="divergente">Com divergência</option><option value="sem_avaliacao">Sem avaliação</option></select></label>
          <label>Desfecho<select value={filters.resultado} onChange={(event) => updateFilter('resultado', event.target.value)}><option value="">Todos</option>{Object.entries(RESULT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        </fieldset>
        {historyError && !history.length ? (
          <div className="genai-state genai-state--error" role="alert"><h3>Não foi possível carregar o histórico.</h3><p>{historyError}</p><button type="button" className="button button-outline" onClick={retryAll}>Tentar novamente</button></div>
        ) : historyLoading && !history.length ? <HistorySkeleton /> : history.length ? (
          <>
            <div className="genai-history-table-wrap">
              <table className="genai-table genai-history-table">
                <thead><tr><th scope="col">Data e hora · ID</th><th scope="col">Modelo</th><th scope="col">Status da pergunta</th><th scope="col">Resultado</th><th scope="col">Status das chamadas</th><th scope="col">Atendida pelo cache</th><th scope="col" className="genai-history-number">Duração</th><th scope="col" className="genai-history-number">Tokens de entrada</th><th scope="col" className="genai-history-number">Tokens de saída</th><th scope="col" className="genai-history-number">Estimativa no plano pago</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
                <tbody>{history.map((item) => <HistoryTableRow key={item.request_id} item={item} onOpen={() => setSelectedId(item.request_id)} />)}</tbody>
              </table>
            </div>
            <div className="genai-mobile-history">
              {history.map((item) => <HistoryCard key={item.request_id} item={item} onOpen={() => setSelectedId(item.request_id)} />)}
            </div>
            <div className="genai-pagination" aria-label="Paginação do histórico">
              <span aria-live="polite">Mostrando {FORMAT_NUMBER.format(history.length)} de {FORMAT_NUMBER.format(total)}</span>
              {(page > 1 || hasMore || historyLoading || historyError) && (
                <div>
                  {historyError && <span role="alert">{historyError}</span>}
                  {page > 1 && (
                    <button type="button" className="button button-outline" onClick={() => setPage(1)}>
                      Ver menos consultas
                    </button>
                  )}
                  {(hasMore || historyLoading || historyError) && (
                    <button type="button" className="button button-outline" disabled={historyLoading}
                      onClick={historyError ? retryAll : () => setPage((value) => value + 1)}>
                      {historyLoading ? 'Carregando…' : historyError ? 'Tentar novamente' : 'Ver mais consultas'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        ) : <p className="genai-empty">{requestIdLookup ? 'Nenhum registro encontrado para este ID. Ele pode ter expirado ou não existir.' : filters.avaliacao === 'divergente' ? 'Nenhuma divergência corresponde a estes filtros.' : hasFilters(filters) ? 'Nenhuma pergunta corresponde a estes filtros.' : 'Nenhuma pergunta neste período.'}</p>}
      </section>

      {selectedId && <PerguntaDetailDialog key={selectedId} requestId={selectedId} onClose={() => setSelectedId(null)} onSessionExpired={onSessionExpired} demo={demo} />}
    </div>
  )
}

function SummaryMetrics({ summary }: { summary: ResumoAnalyticsGenAi }) {
  const { metricas } = summary
  const precision = metricas.concordancia_referencia
  const clean = metricas.sem_falhas ?? metricas.sucessos
  const cost = metricas.custo_estimado
  const { paidEquivalent, showPaidEquivalent, coveredCalls } = getPaidReference(summary)
  const costText = paidEquivalent !== null && paidEquivalent > 0 && paidEquivalent < 0.0001
    ? '< US$ 0,0001'
    : paidEquivalent === null ? '—' : formatCost(paidEquivalent, 'USD', 4)
  const costSubtitle = showPaidEquivalent
    ? `${coveredCalls} de ${cost.tentativas_total} chamadas com estimativa`
    : cost.tentativas_total === 0 ? 'Sem chamadas ao modelo' : 'Estimativa indisponível'
  const costHelp = 'Referência calculada pelas tarifas públicas e pelos dados disponíveis. Consulte o provedor para conferir a cobrança da conta.'
  const timeHelp = <>
    <p><b>Tempo mediano</b> indica em quanto tempo pelo menos metade das perguntas recebeu resposta.</p>
    <p><b>95% em até</b> indica o tempo suficiente para responder a pelo menos 95% das perguntas. O gráfico calcula esse valor por dia.</p>
    <p>Os dois tempos consideram apenas respostas concluídas com sucesso.</p>
  </>
  const sampleSize = metricas.latencia.base
  return (
    <div className="genai-metrics-grid">
      <Metric label="Perguntas" value={FORMAT_NUMBER.format(metricas.perguntas)} detail={`${FORMAT_NUMBER.format(metricas.chamadas_modelo)} chamadas ao modelo`} help="Conta as perguntas finalizadas no período. Uma pergunta pode acionar o modelo várias vezes, ou nenhuma quando for atendida pelo cache." />
      <Metric label="Tempo mediano" value={formatDuration(metricas.latencia.p50_ms)} detail={metricas.latencia.p95_ms === null ? 'Sem tempos registrados' : `95% em até ${formatDuration(metricas.latencia.p95_ms)} · ${FORMAT_NUMBER.format(sampleSize)} ${sampleSize === 1 ? 'resposta' : 'respostas'}`} help={timeHelp} />
      <Metric label="Concluídas sem falha registrada" value={formatRate(clean.taxa)} detail={`${FORMAT_NUMBER.format(clean.quantidade)} de ${FORMAT_NUMBER.format(clean.base)} sem falhas`} help="Divide as perguntas concluídas sem falhas registradas pelo total de perguntas finalizadas. Uma consulta sem resultados pode concluir normalmente. Uma falha recuperada entra em Concluídas com falhas." />
      <Metric label="Concordância com a referência" value={precision ? `${precision.base} de ${metricas.perguntas}` : '—'}
        detail={precision?.base ? `Perguntas avaliadas (${formatRate(metricas.perguntas ? precision.base / metricas.perguntas : null)}) · ${precision.concordantes} de ${precision.base} concordaram` : 'Sem verificações registradas'}
        help={<><p>Compara os dados retornados com a consulta de referência. A cobertura considera todas as comparações registradas no período.</p>{precision && <p>{FORMAT_NUMBER.format(precision.divergentes)} divergentes · {FORMAT_NUMBER.format(precision.sem_avaliacao)} sem avaliação · {FORMAT_NUMBER.format(precision.recuperadas)} concluídas após falhas.</p>}<p>A métrica avalia os dados, não a redação da resposta.</p></>} />
      <Metric label="Cache" value={formatRate(metricas.cache.taxa)} detail={`${FORMAT_NUMBER.format(metricas.cache.acertos)} de ${FORMAT_NUMBER.format(metricas.cache.base)} perguntas atendidas`} tone="cool" help="Percentual de perguntas que reutilizaram uma resposta recente, poupando novas chamadas ao modelo." />
      <Metric label="Estimativa no plano pago" value={costText} detail={costSubtitle} tone="gold" help={costHelp} />
    </div>
  )
}

const OUTCOME_LABEL: Record<'concluidas_sem_falhas' | 'concluidas_com_falhas' | 'sem_resposta' | 'canceladas', string> = {
  concluidas_sem_falhas: 'Concluídas sem falhas',
  concluidas_com_falhas: 'Concluídas com falhas',
  sem_resposta: 'Sem resposta por erro ou timeout',
  canceladas: 'Canceladas',
}
const OUTCOME_STATUS: Record<keyof typeof OUTCOME_LABEL, string> = {
  concluidas_sem_falhas: 'concluida_sem_falhas',
  concluidas_com_falhas: 'concluida_com_falhas',
  sem_resposta: 'sem_resposta',
  canceladas: 'cancelada',
}
const RESULT_LABEL: Record<string, string> = {
  com_dados: 'Com dados',
  sem_resultados: 'Sem resultados',
  pediu_esclarecimento: 'Pediu esclarecimento',
  fora_do_escopo: 'Fora do escopo',
  resposta_de_ajuda: 'Resposta de ajuda',
  nao_registrado: 'Não registrado',
}

function DiagnosticSummary({ summary, onFilterStatus }: { summary: ResumoAnalyticsGenAi; onFilterStatus: (status: string) => void }) {
  const outcomes = summary.metricas.desfechos
  if (!outcomes) return null
  return <section className="analytics-panel genai-outcome-panel" aria-labelledby="genai-outcome-title">
    <div className="genai-history-heading"><div><p className="eyebrow">DESFECHO DAS PERGUNTAS</p><h2 id="genai-outcome-title">O que aconteceu no período</h2></div><span>{FORMAT_NUMBER.format(summary.metricas.perguntas)} perguntas no total</span></div>
    <div className="genai-outcome-grid">
      {(Object.keys(OUTCOME_LABEL) as Array<keyof typeof OUTCOME_LABEL>).map((key) => {
        const bucket = outcomes[key]
        return <button key={key} type="button" className={`genai-outcome-card genai-outcome-card--${key}`} onClick={() => onFilterStatus(OUTCOME_STATUS[key])}>
          <span>{OUTCOME_LABEL[key]}</span><strong>{FORMAT_NUMBER.format(bucket.quantidade)}</strong>
          <span className="genai-mobile-outcome">{OUTCOME_LABEL[key]} · {FORMAT_NUMBER.format(bucket.quantidade)}</span>
          <small>{formatRate(bucket.taxa)} · {FORMAT_NUMBER.format(bucket.quantidade)} de {FORMAT_NUMBER.format(bucket.base)} perguntas</small>
          <span className="genai-outcome-action">Ver no histórico →</span>

        </button>
      })}
    </div>
    {summary.metricas.pendentes_atrasadas && summary.metricas.pendentes_atrasadas.quantidade > 0 && <p className="genai-pending-note" role="status">{FORMAT_NUMBER.format(summary.metricas.pendentes_atrasadas.quantidade)} consultas em andamento há mais de {summary.metricas.pendentes_atrasadas.limite_segundos}s. Elas ainda não são timeouts confirmados.</p>}

  </section>
}

type DailyPoint = ResumoAnalyticsGenAi['evolucao'][number]

const OUTCOME_KEYS = Object.keys(OUTCOME_LABEL) as Array<keyof typeof OUTCOME_LABEL>

function dailyTooltipDetails(day: DailyPoint) {
  const items = [
    ['Perguntas', day.perguntas] as const,
    ...OUTCOME_KEYS.map((key) => [OUTCOME_LABEL[key], day[key]] as const),
    ['Chamadas ao modelo', day.chamadas_modelo] as const,
    ['Com sucesso', day.status_chamadas?.sucesso] as const,
    ['Com erro', day.status_chamadas?.erro] as const,
    ['Com tempo esgotado', day.status_chamadas?.timeout] as const,
  ]
  return items.flatMap(([label, count], index) => count == null || (count === 0 && index !== 0 && index !== OUTCOME_KEYS.length + 1) ? [] : [{ label, count }])
}

function DailyChartDetail({ active, showBreakdown = false }: { active: { day: DailyPoint; value?: string } | null; showBreakdown?: boolean }) {
  return <div className={`genai-chart-detail${showBreakdown ? ' genai-chart-detail--breakdown' : ''}`}>
    {active ? <div className="genai-chart-tooltip" aria-hidden="true">
      <div><strong>{formatDay(active.day.data)}</strong>{active.value && <p>{active.value}</p>}</div>
      {showBreakdown && <ul>{dailyTooltipDetails(active.day).map(({ label, count }) =>
        <li key={label}>{label} <strong>{FORMAT_NUMBER.format(count)}</strong></li>
      )}</ul>}
    </div> : <span>Passe o cursor ou selecione um ponto do gráfico para ver os dados do dia.</span>}
  </div>
}

function dailyPointLabel(day: DailyPoint, value?: string) {
  const details = value === undefined ? dailyTooltipDetails(day).map(({ label, count }) => `${label}: ${FORMAT_NUMBER.format(count)}`) : [value]
  return [formatDay(day.data), ...details].join(' · ')
}

function OutcomeDailyChart({ summary }: { summary: ResumoAnalyticsGenAi }) {
  const rows = summary.evolucao
  const keys = OUTCOME_KEYS
  const [active, setActive] = useState<DailyPoint | null>(null)
  const colors: Record<keyof typeof OUTCOME_LABEL, string> = { concluidas_sem_falhas: '#82dc91', concluidas_com_falhas: '#f0d591', sem_resposta: '#ff8f98', canceladas: '#aeb8ca' }
  const max = Math.max(1, ...rows.map((day) => day.total_periodo ?? keys.reduce((total, key) => total + (day[key] ?? 0), 0)))
  return <div className="genai-outcome-chart">
    <div className="genai-outcome-legend">{keys.map((key) => <span key={key}><i style={{ background: colors[key] }} />{OUTCOME_LABEL[key]}</span>)}</div>
    <div className="genai-outcome-plot">
      <div className="genai-outcome-bars" role="group" aria-label="Perguntas por desfecho, agrupadas por dia">
        {rows.map((day) => {
          const count = keys.reduce((total, key) => total + (day[key] ?? 0), 0)
          if (count === 0) return <div className="genai-outcome-day" key={day.data} aria-hidden="true" />
          const height = count / max * 155
          return <div className="genai-outcome-day" key={day.data}>
            <button type="button" className="genai-outcome-bar-column" aria-label={dailyPointLabel(day)}
              style={{ minHeight: Math.max(12, height) }}
              onPointerEnter={() => setActive(day)} onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(day)} onBlur={() => setActive(null)}
              onClick={() => setActive(day)} onKeyDown={(event) => { if (event.key === 'Escape') setActive(null) }}>
              <span className="genai-outcome-bar" style={{ height }} aria-hidden="true">{keys.map((key) => {
                const value = day[key] ?? 0
                return value ? <i key={key} style={{ height: `${(value / count) * 100}%`, background: colors[key] }} /> : null
              })}</span>
            </button>
          </div>
        })}
      </div>
    </div>
    <DailyChartDetail active={active ? { day: active } : null} showBreakdown />
    <DailyValues key={`${rows.at(-1)?.data}:${rows.length}`} columns={['Sem falhas', 'Com falhas', 'Sem resposta', 'Canceladas']}
      rows={rows.map((day) => ({ date: day.data, values: keys.map((key) => FORMAT_NUMBER.format(day[key] ?? 0)) }))} />
  </div>
}

function Metric({ label, value, detail, tone = '', help }: { label: string; value: string; detail: string; tone?: string; help: ReactNode }) {
  return <article className={`genai-metric genai-metric--with-help ${tone ? `genai-metric--${tone}` : ''}`}>
    <span>{label}</span><strong>{value}</strong><small>{detail}</small>
    <details className="genai-metric-help">
      <summary aria-label={`Entender a métrica ${label}`}><span className="analytics-desktop-label">?</span><span className="analytics-mobile-label">Sobre {label.toLocaleLowerCase('pt-BR')}</span></summary>
      <div>{help}</div>
    </details>
  </article>
}

function MetricSkeletons() {
  return <div className="genai-metrics-grid" aria-label="Carregando indicadores">{Array.from({ length: 6 }, (_, index) => <span className="genai-skeleton" key={index} />)}</div>
}

function getPaidReference(summary: ResumoAnalyticsGenAi) {
  const coveredCalls = summary.evolucao.reduce((total, day) => total + (day.chamadas_com_referencia ?? 0), 0)
  const paidEquivalent = coveredCalls > 0
    ? summary.evolucao.reduce((total, day) => total + (day.referencia_paga ?? 0), 0)
    : null
  return { paidEquivalent, showPaidEquivalent: paidEquivalent !== null, coveredCalls }
}

function DailyChart({ summary, metric }: { summary: ResumoAnalyticsGenAi; metric: MetricaLinhaGrafico }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: 600, height: 180 })
  const [activePoint, setActivePoint] = useState<{ day: DailyPoint; value: string; x: number; y: number } | null>(null)
  const data = metric === 'custo_estimado' ? summary.evolucao.map((day) => ({
    ...day, custo_estimado: day.referencia_paga ?? null, moeda: 'USD',
  })) : summary.evolucao
  const available = data.filter((point) => point[metric] !== null)
  const hasValues = available.length > 0
  useEffect(() => {
    const plot = svgRef.current
    if (!plot) return

    const measure = () => {
      const { width, height } = plot.getBoundingClientRect()
      if (width > 24 && height > 50) setSize({ width, height })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      measure()
      setActivePoint(null)
    })
    observer.observe(plot)
    return () => observer.disconnect()
  }, [hasValues])

  if (!hasValues) return <p className="genai-empty">Não há valores disponíveis para esta métrica neste período.</p>
  const max = Math.max(...available.map((point) => point[metric] as number)) || 1
  const inset = 10
  const top = 24
  const bottom = size.height - 26
  const plotHeight = bottom - top
  const coordinates = data.map((point, index) => {
    const value = point[metric]
    if (value === null) return null
    const x = inset + (data.length <= 1 ? 0 : index / (data.length - 1) * (size.width - 2 * inset))
    const y = bottom - value / max * plotHeight
    return { point: `${x},${y}`, x, y, key: point.data, day: point, value }
  })
  const segments: string[][] = []
  for (const coordinate of coordinates) {
    if (!coordinate) {
      if (segments.at(-1)?.length) segments.push([])
      continue
    }
    if (!segments.length) segments.push([])
    segments.at(-1)?.push(coordinate.point)
  }
  const isLatency = metric === 'latencia_p95_ms'
  const visibleSegments = segments.filter((segment) => segment.length > 1)
  const currency = data.find((point) => point.moeda)?.moeda ?? 'USD'
  const valueFor = (value: number | null) => {
    if (value === null) return metric === 'latencia_p95_ms' ? 'Sem respostas medidas' : 'Indisponível'
    if (metric === 'perguntas') return FORMAT_NUMBER.format(value)
    if (metric === 'latencia_p95_ms') return formatDuration(value)
    return formatCost(value, currency)
  }
  const first = data[0]?.data ? FORMAT_DATE.format(new Date(`${data[0].data}T12:00:00`)) : ''
  const last = data.at(-1)?.data ? FORMAT_DATE.format(new Date(`${data.at(-1)?.data}T12:00:00`)) : ''
  return (
    <div className="genai-daily-chart-wrap">
      <svg ref={svgRef} className="genai-daily-chart" viewBox={`0 0 ${size.width} ${size.height}`} role="group" aria-label={`${chartTitle(metric)} por dia, de ${first} a ${last}`}>
        {[0, 1, 2, 3].map((step) => {
          const y = top + plotHeight * step / 3
          return <line key={step} x1={inset} x2={size.width - inset} y1={y} y2={y} />
        })}
        {visibleSegments.map((segment, index) => <polyline key={index} points={segment.join(' ')} />)}
        {coordinates.map((coordinate) => {
          if (!coordinate) return null
          const value = `${chartTitle(metric)}: ${valueFor(coordinate.value)}`
          const showPoint = () => setActivePoint({ day: coordinate.day, value, x: coordinate.x, y: coordinate.y })
          return <g key={coordinate.key}>
            <circle cx={coordinate.x} cy={coordinate.y} r="2.5" aria-hidden="true" />
            <circle className="genai-chart-point-hit" cx={coordinate.x} cy={coordinate.y} r="8" tabIndex={0}
              aria-label={dailyPointLabel(coordinate.day, value)}
              onPointerEnter={showPoint}
              onPointerLeave={() => setActivePoint(null)}
              onFocus={showPoint}
              onBlur={() => setActivePoint(null)}
              onClick={showPoint}
              onKeyDown={(event) => { if (event.key === 'Escape') setActivePoint(null) }} />
          </g>
        })}
      </svg>
      {activePoint && <div className="genai-chart-tooltip genai-point-tooltip" aria-hidden="true"
        style={{ left: `clamp(0px, ${activePoint.x}px - var(--point-tooltip-width) / 2, 100% - var(--point-tooltip-width))`, top: activePoint.y < 64 ? activePoint.y + 10 : activePoint.y - 10, transform: activePoint.y < 64 ? undefined : 'translateY(-100%)' }}>
        <strong>{formatDay(activePoint.day.data)}</strong>
        <p>{activePoint.value}</p>
      </div>}
      {isLatency && available.length < data.length && <p className="genai-muted">Dias sem medição aparecem como lacunas.</p>}
      <DailyValues key={`${data.at(-1)?.data}:${data.length}`} columns={[chartTitle(metric)]}
        rows={data.map((point) => ({ date: point.data, values: [valueFor(point[metric])] }))} />
    </div>
  )
}

function DailyValues({ columns, rows }: { columns: string[]; rows: Array<{ date: string; values: string[] }> }) {
  const [page, setPage] = useState(0)
  const daysPerPage = 7
  const from = Math.max(0, rows.length - (page + 1) * daysPerPage)
  const to = rows.length - page * daysPerPage
  const visible = rows.slice(from, to).reverse()

  return <details className="genai-chart-values">
    <summary>Valores diários para leitura</summary>
    <div className="genai-table-scroll genai-daily-values-scroll" tabIndex={0} role="region" aria-label="Tabela de valores diários">
      <table className="genai-table genai-daily-values">
        <thead><tr><th scope="col">Data</th>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{visible.map(({ date, values }) => <tr key={date}><th scope="row">{formatDay(date)}</th>{values.map((value, index) => <td key={columns[index]}>{value}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {rows.length > daysPerPage && <div className="genai-pagination">
      <span aria-live="polite">{formatDay(rows[from].date)} a {formatDay(rows[to - 1].date)}</span>
      <div>
        <button type="button" className="button button-outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Dias mais recentes</button>
        <button type="button" className="button button-outline" disabled={from === 0} onClick={() => setPage(page + 1)}>Dias anteriores</button>
      </div>
    </div>}
  </details>
}

function HistoryTableRow({ item, onOpen }: { item: PerguntaAnalyticsGenAi; onOpen: () => void }) {
  return <tr>
    <td>{FORMAT_DATE_TIME.format(new Date(item.iniciada_em))}<small className="genai-request-id">{item.request_id}</small></td>
    <td className="genai-wrap-value">{item.modelos?.join(', ') || 'Sem chamada'}</td>
    <td><StatusBadge status={item.status} failures={item.falhas_modelo} pendingDelayed={item.pendente_atrasada} />{item.causa && <small className="genai-inline-note">{causeLabel(item.causa)}</small>}</td>
    <td><ResultLabel result={item.resultado} /></td>
    <td><CallStatuses item={item} /></td>
    <td>{item.cache_hit ? 'Sim' : 'Não'}</td>
    <td className="genai-history-number">{formatDuration(item.duracao_ms)}</td>
    <td className="genai-history-number"><TokenUsage value={item.tokens_entrada} known={item.tentativas_com_tokens_entrada} total={item.chamadas_modelo} /></td>
    <td className="genai-history-number"><TokenUsage value={item.tokens_saida} known={item.tentativas_com_tokens_saida} total={item.chamadas_modelo} /></td>
    <td className="genai-history-number"><PaidEstimate value={item.referencia_paga} known={item.chamadas_com_referencia} total={item.chamadas_modelo} /></td>
    <td><button type="button" className="genai-detail-button" onClick={onOpen}>Ver detalhes</button></td>
  </tr>
}

function HistoryCard({ item, onOpen }: { item: PerguntaAnalyticsGenAi; onOpen: () => void }) {
  const model = item.cache_hit ? 'Cache' : item.modelos?.join(', ') || 'Sem chamada'
  return <article className="genai-history-card">
    <div className="genai-history-card-top">
      <StatusBadge status={item.status} failures={item.falhas_modelo} pendingDelayed={item.pendente_atrasada} />
    </div>
    <p className="genai-request-id">{item.request_id}</p>
    <p className="genai-history-card-meta">{model} · {formatDuration(item.duracao_ms)}</p>
    <button type="button" className="genai-detail-button" onClick={onOpen}>Ver detalhes</button>
  </article>
}

function StatusBadge({ status, failures = 0, pendingDelayed = false }: { status: StatusPerguntaGenAi; failures?: number; pendingDelayed?: boolean }) {
  const recovered = status === 'sucesso' && failures > 0
  const pendingLabel = status === 'em_andamento'
    ? pendingDelayed ? 'Pendente há mais de 30 s' : 'Em andamento'
    : null
  const label = recovered ? 'Concluída com falhas' : status === 'sucesso' ? 'Concluída sem falhas' : pendingLabel ?? STATUS_LABEL[status]
  return <span className={`genai-status genai-status--${pendingLabel ? 'pending' : recovered ? 'recovered' : status}`}><i aria-hidden="true" />{label}</span>
}

function ResultLabel({ result }: { result?: PerguntaAnalyticsGenAi['resultado'] }) {
  const values = result === undefined ? [] : Array.isArray(result) ? result : [result]
  return <span className="genai-result-label">{values.length ? values.map((value) => RESULT_LABEL[value] ?? RESULT_LABEL.nao_registrado).join(', ') : RESULT_LABEL.nao_registrado}</span>
}

const ATTEMPT_LABELS = [
  ['sucesso', 'com sucesso'],
  ['erro', 'com erro'],
  ['timeout', 'com tempo esgotado'],
] as const

function CallStatuses({ item }: { item: PerguntaAnalyticsGenAi }) {
  if (!item.chamadas_modelo) return <span>Sem chamadas</span>
  const statuses = ATTEMPT_LABELS.filter(([key]) => item.status_chamadas?.[key])
  if (!statuses.length) return <span>Não informado</span>
  return <ul className="genai-call-statuses">
    {statuses.map(([key, label]) => <li key={key} className={`genai-call-status genai-status--${key}`}>
      {item.status_chamadas?.[key]} {label}
    </li>)}
  </ul>
}

function AttemptFailureNote({ failures = 0, onClick }: { failures?: number; onClick?: () => void }) {
  if (!failures) return null
  return onClick
    ? <button type="button" className="genai-attempt-failure genai-link-button" onClick={onClick}>{failures} {failures === 1 ? 'chamada com falha' : 'chamadas com falha'} · ver histórico</button>
    : <small className="genai-attempt-failure">{failures} {failures === 1 ? 'chamada com falha' : 'chamadas com falha'}</small>
}

function HistorySkeleton() {
  return <div className="genai-history-skeleton" aria-label="Carregando histórico">{Array.from({ length: 5 }, (_, index) => <span className="genai-skeleton" key={index} />)}</div>
}

function PerguntaDetailDialog({
  requestId,
  onClose,
  onSessionExpired,
  demo,
}: {
  requestId: string
  onClose: () => void
  onSessionExpired?: () => void
  demo: boolean
}) {
  const [detailState, setDetailState] = useState<AsyncValue<DetalhePerguntaAnalyticsGenAi>>({ key: null, data: null, error: '' })
  const [retry, setRetry] = useState(0)
  const detailKey = `${requestId}:${retry}`
  const loading = detailState.key !== detailKey
  const detail = loading ? null : detailState.data
  const error = loading ? '' : detailState.error
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const load = demo ? demoAnalytics.detail : obterDetalhePerguntaAnalyticsGenAi
    void load(requestId, controller.signal)
      .then((value) => { if (active) setDetailState({ key: detailKey, data: value, error: '' }) })
      .catch((failure: unknown) => {
        if (!active || controller.signal.aborted) return
        setDetailState({ key: detailKey, data: null, error: messageForError(failure, onSessionExpired) })
      })
    return () => { active = false; controller.abort() }
  }, [demo, requestId, retry, detailKey, onSessionExpired])

  return <Dialog title={`Detalhe da pergunta ${requestId}`} className="genai-detail-dialog" onClose={onClose}>
    <div className="genai-detail-title"><p className="eyebrow">DETALHE DA PERGUNTA</p><h2>Rastreamento da resposta</h2><small className="genai-request-id">{requestId}</small></div>
    {loading ? <div className="genai-detail-loading" role="status">Carregando detalhes…</div> : error ? (
      <div className="genai-state genai-state--error" role="alert"><h3>Não foi possível abrir este detalhe.</h3><p>{error}</p>{!error.includes('sessão') && !error.includes('administradora') && <button type="button" className="button button-outline" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</button>}</div>
    ) : detail ? <DetailContent detail={detail} /> : null}
  </Dialog>
}

function DetailContent({ detail }: { detail: DetalhePerguntaAnalyticsGenAi }) {
  const checks = detail.etapas.filter((stage) =>
    stage.nome === 'validacao_referencia' || stage.nome === 'validacao_referencia_retroativa')
  const divergences = checks.filter((stage) => stage.status === 'erro').length
  const matches = checks.filter((stage) => stage.status === 'sucesso').length
  const referenceOutcome = detail.concordancia_referencia
  const attempts = [...detail.tentativas].sort((left, right) =>
    (left.numero_tentativa ?? 0) - (right.numero_tentativa ?? 0))
  return <div className="genai-detail-content">
    <section className="genai-detail-section genai-diagnosis-section">
      <h3>Diagnóstico e desfecho</h3>
      <div className="genai-diagnosis-grid">
        <article><span>O que ocorreu</span><strong>{detail.em_andamento ? detail.pendente_atrasada ? 'Em andamento há mais de 30 s' : 'Em andamento' : causeLabel(detail.causa)}</strong></article>
        <article><span>Etapa</span><strong>{detail.etapa_falha ? stageLabel(detail.etapa_falha) : detail.em_andamento ? 'Ainda não finalizada' : 'Sem falha registrada'}</strong></article>
        <article><span>Provedor com falha</span><strong>{detail.provedor_falho ?? 'Não registrado'}</strong></article>
        <article><span>Recebeu resposta</span><strong>{detail.em_andamento ? 'Aguardando resposta' : detail.recebeu_resposta === null || detail.recebeu_resposta === undefined ? 'Não registrado' : detail.recebeu_resposta ? 'Sim' : 'Não'}</strong></article>
        <article><span>Resultado</span><strong><ResultLabel result={detail.resultado} /></strong></article>
        <article><span>Recuperação</span><strong>{detail.em_andamento ? 'Ainda em andamento' : detail.recuperada ? 'A pergunta recebeu resposta após uma falha' : detail.recebeu_resposta === false ? 'Não recuperada' : detail.recebeu_resposta ? 'Sem falha anterior registrada' : 'Não registrado'}</strong></article>
      </div>
      {detail.causa && <p className="genai-muted">Causa: {causeLabel(detail.causa)}{detail.causa ? ` · código: ${detail.causa}` : ''}</p>}
    </section>
    <section className="genai-detail-section">
      <h3>Concordância com a referência</h3>
      <p className="genai-muted">{referenceOutcome === 'concordante'
        ? 'Dados compatíveis com a referência.'
        : referenceOutcome === 'divergente'
          ? 'Os dados divergiram da consulta de referência.'
          : referenceOutcome === 'sem_avaliacao'
            ? 'Não houve avaliação de concordância para esta pergunta.'
            : checks.length
        ? `${matches} ${matches === 1 ? 'comparação compatível' : 'comparações compatíveis'} e ${divergences} ${divergences === 1 ? 'divergência' : 'divergências'} com os dados de referência.`
        : 'Sem verificação de concordância registrada para esta resposta.'}</p>
      {checks.some((stage) => stage.nome === 'validacao_referencia_retroativa') && <p className="genai-muted">Revisão posterior à resposta.</p>}
      {detail.resultado && <p className="genai-muted">Desfecho: <ResultLabel result={detail.resultado} /></p>}
      <p className="genai-muted">A comparação cobre os dados retornados. A conversa original e a avaliação da clareza do texto ficam fora deste painel.</p>
    </section>
    <section className="genai-detail-section">
      <h3>Pergunta de referência</h3>
      <p className="genai-muted">Caso de teste do CineData usado para comparar os dados retornados com o resultado esperado.</p>
      {detail.pergunta_referencia
        ? <p className="genai-stage-note">{detail.pergunta_referencia}</p>
        : <p className="genai-muted">Nenhum caso de referência foi associado a esta consulta.</p>}
    </section>
    <div className="genai-detail-summary">
      <DetailSummary label="Iniciada" value={formatDateTimeNullable(detail.iniciada_em)} />
      <article><span>Status da pergunta</span><div><StatusBadge status={detail.status} failures={detail.tentativas.filter((attempt) => attempt.status !== 'sucesso').length} pendingDelayed={detail.pendente_atrasada} /></div></article>
      <DetailSummary label="Duração total" value={formatDuration(detail.duracao_total_ms)} />
      <DetailSummary label="Até o primeiro progresso" value={formatDuration(detail.primeiro_progresso_ms ?? null)} />
      <DetailSummary label="Até a resposta final" value={formatDuration(detail.resposta_final_ms ?? null)} />
      <DetailSummary label="Origem" value={detail.origem ? sourceText(detail.origem) : 'Indisponível'} />
    </div>
    {Object.keys(detail.filtros).length > 0 && <section className="genai-detail-section"><h3>Filtros aplicados</h3><div className="genai-filter-values">{Object.entries(detail.filtros).map(([key, value]) => <span key={key}>{filterLabel(key)}: {displayValue(value)}</span>)}</div></section>}
    <section className="genai-detail-section"><h3>Etapas</h3>{detail.cache_hit && <p className="genai-stage-note">Servido do cache · sem chamadas ao modelo.</p>}
      {detail.etapas.length ? <ul className="genai-stage-list">{detail.etapas.map((stage, index) => <li key={`${stage.nome}-${index}`}><span>{stageLabel(stage.nome)} <small>{statusText(stage.status)}</small></span>{stage.nome !== 'validacao_referencia_retroativa' && <b>{formatDuration(stage.duracao_ms)}</b>}</li>)}</ul> : <p className="genai-muted">Sem etapas registradas.</p>}
    </section>
    <section className="genai-detail-section"><h3>Linha do tempo de chamadas e fallbacks</h3>{attempts.length ? <div className="genai-attempt-list">{attempts.map((attempt, index) => <article key={`${attempt.provedor}-${attempt.modelo}-${index}`}>
      <div><strong>{attempt.numero_tentativa ? `Tentativa ${attempt.numero_tentativa} · ` : `Tentativa ${index + 1} · `}{attempt.provedor} · <span className="genai-wrap-value">{attempt.modelo}</span></strong><StatusText status={attempt.status} /></div>
      <p>{formatDuration(attempt.duracao_ms)} · {formatNullableNumber(attempt.tokens_entrada)} tokens de entrada · {formatNullableNumber(attempt.tokens_saida)} de saída</p>
      <p>{formatCost(attempt.custo_estimado, attempt.moeda)}{attempt.codigo_erro ? ` · ${attemptFailureLabel(attempt.codigo_erro)} (${attempt.codigo_erro})` : ''}</p>
      {attempt.recuperada && <span className="genai-fallback-label">A próxima tentativa recuperou a resposta</span>}
      {attempt.fallback && <span className="genai-fallback-label">Fallback vinculado a esta pergunta</span>}
    </article>)}</div> : <p className="genai-muted">Nenhuma chamada ao modelo.</p>}</section>
    <div className="genai-detail-sql-grid">
      <SqlBlock title="SQL gerado" sql={detail.sql_gerado} />
      <SqlBlock title="SQL executado" sql={detail.sql_executado} rows={detail.linhas_retornadas} />
    </div>
  </div>
}

function DetailSummary({ label, value }: { label: string; value: string }) {
  return <article><span>{label}</span><strong>{value}</strong></article>
}

function SqlBlock({ title, sql, rows }: { title: string; sql: string | null; rows?: number | null }) {
  return <section className="genai-detail-section"><h3>{title}</h3>{sql ? <><pre className="genai-sql">{sql}</pre><p className="genai-muted">Valores literais podem estar ocultados por privacidade.</p></> : <p className="genai-muted">Sem etapa SQL para esta resposta.</p>}{rows !== undefined && <p className="genai-muted">{rows === null ? 'Número de linhas indisponível.' : `${FORMAT_NUMBER.format(rows)} ${rows === 1 ? 'linha retornada' : 'linhas retornadas'}`}</p>}</section>
}

function StatusText({ status }: { status: string }) {
  const normalized = status.toLowerCase()
  const style = normalized.includes('erro') || normalized.includes('timeout') ? 'error' : normalized.includes('sucesso') || normalized.includes('success') ? 'success' : 'neutral'
  const label = ({ success: 'Sucesso', sucesso: 'Sucesso', error: 'Erro', erro: 'Erro', timeout: 'Tempo esgotado', cancelled: 'Cancelada', cancelada: 'Cancelada' } as Record<string, string>)[normalized] ?? status
  return <span className={`genai-attempt-status genai-attempt-status--${style}`}>{label}</span>
}

function messageForError(error: unknown, onSessionExpired?: () => void): string {
  if (error instanceof ErroDaApi) {
    if (error.status === 401) {
      onSessionExpired?.()
      return 'Sua sessão expirou. Entre novamente para continuar.'
    }
    if (error.status === 403) return 'Esta área exige uma conta administradora.'
    if (error.status === 404) return 'O registro não existe ou não está disponível.'
    if (error.status === 503) return 'O serviço de telemetria está indisponível. Tente novamente em instantes.'
    return error.message
  }
  return error instanceof Error ? error.message : 'Ocorreu um erro inesperado. Tente novamente.'
}

function formatCost(value: number | null, currency: string | null, maximumFractionDigits = 10): string {
  if (value === null) return 'Custo indisponível'
  const currencyCode = currency ?? 'USD'
  try {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: currencyCode,
      maximumFractionDigits,
    }).format(value)
  }
  catch { return `${FORMAT_NUMBER.format(value)} ${currencyCode}` }
}

function formatDuration(milliseconds: number | null): string {
  if (milliseconds === null) return 'Indisponível'
  if (milliseconds < 1000) return `${FORMAT_NUMBER.format(milliseconds)} ms`
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(milliseconds / 1000)} s`
}

function formatRate(value: number | null): string {
  return value === null ? 'Indisponível' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value * 100)}%`
}

function formatNullableNumber(value: number | null): string { return value === null ? 'Não informado' : FORMAT_NUMBER.format(value) }
function TokenUsage({ value, known, total }: { value?: number | null; known?: number | null; total: number }) {
  return <>
    {formatNullableNumber(value ?? null)}
    {value != null && known != null && known < total && <small className="genai-token-coverage">Tokens em {known} de {total} chamadas</small>}
  </>
}
function hasFilters(filters: Filtros): boolean { return Object.values(filters).some(Boolean) }
function PaidEstimate({ value, known, total }: { value?: number | null; known?: number; total: number }) {
  if (value == null) return 'Estimativa indisponível'
  return <>
    {formatCost(value, 'USD')}
    {known != null && known < total && <small className="genai-token-coverage">{known} de {total} chamadas com estimativa</small>}
    {total === 0 && <small className="genai-token-coverage">Sem chamadas ao modelo</small>}
  </>
}

function chartTitle(metric: MetricaGrafico): string { return metric === 'perguntas' ? 'Perguntas' : metric === 'latencia_p95_ms' ? 'Tempo (95%)' : metric === 'custo_estimado' ? 'Estimativa no plano pago' : 'Desfechos' }
function statusText(status: string): string { return STATUS_LABEL[status as StatusPerguntaGenAi] ?? status }
function causeLabel(cause?: string | null): string {
  if (!cause) return 'Motivo não registrado'
  const labels: Record<string, string> = {
    provider_not_configured: 'Provedor não configurado',
    provider_unavailable: 'Provedor indisponível',
    provider_timeout: 'Provedor excedeu o tempo limite',
    provider_auth: 'Falha de autenticação no provedor',
    rate_limited: 'Limite de chamadas do provedor atingido',
    provider_error: 'Falha no provedor',
    query_timeout: 'Tempo limite da consulta excedido',
    gold_unavailable: 'Banco de dados indisponível',
    guardrail_rejected: 'Consulta bloqueada por regra de segurança',
    unsupported_question: 'Pergunta fora do suporte disponível',
    ambiguous_question: 'Pergunta precisa de esclarecimento',
    agent_error: 'Falha no processamento da pergunta',
    internal_error: 'Falha interna',
  }
  return labels[cause] ?? 'Motivo não registrado'
}
function attemptFailureLabel(code: string): string {
  const labels: Record<string, string> = {
    timeout: 'Tempo limite excedido',
    provider_timeout: 'Provedor excedeu o tempo limite',
    rate_limited: 'Limite de chamadas do provedor atingido',
    provider_auth: 'Falha de autenticação no provedor',
    provider_unavailable: 'Provedor indisponível',
    provider_error: 'Falha no provedor',
  }
  return labels[code] ?? 'Falha registrada'
}

function formatDay(value: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
}
function sourceText(source: string): string { return ({ gold: 'Dados do catálogo', platform: 'Ajuda do CineData', semantic: 'Busca semântica', mixed: 'Dados e busca semântica' })[source] ?? source }
function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    agente: 'Processamento da pergunta',
    cache: 'Consulta ao cache',
    geracao_modelo: 'Resposta do modelo',
    geracao_sql: 'Geração da consulta',
    execucao_gold: 'Execução no banco de dados',
    execucao_sql: 'Execução no banco de dados',
    provedor: 'Chamada ao provedor',
    gold: 'Consulta ao banco de dados',
    validacao_pergunta: 'Validação da pergunta',
    geracao_consulta: 'Geração da consulta',
    consulta_referencia: 'Consulta de referência',
    validacao_referencia: 'Validação com consulta de referência',
    validacao_referencia_retroativa: 'Revisão posterior com consulta de referência',
    montagem_resposta: 'Montagem da resposta',
    sql_generation: 'Geração da consulta',
    gold_execution: 'Execução no banco de dados',
  }
  return labels[stage] ?? stage.replaceAll('_', ' ')
}
function formatDateTimeNullable(value: string | null): string { return value ? FORMAT_DATE_TIME.format(new Date(value)) : 'Indisponível' }
function filterLabel(key: string): string { return key.replaceAll('_', ' ').replace(/^./, (letter) => letter.toLocaleUpperCase('pt-BR')) }
function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(displayValue).join(', ')
  if (typeof value === 'object' && value !== null) return Object.values(value).map(displayValue).join(', ')
  return String(value)
}
