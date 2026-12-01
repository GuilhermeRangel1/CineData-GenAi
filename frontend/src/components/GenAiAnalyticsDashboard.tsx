import { useEffect, useMemo, useState, type ReactNode } from 'react'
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
import './GenAiAnalyticsDashboard.css'

type Periodo = 7 | 30 | 90
type MetricaGrafico = 'perguntas' | 'latencia_p95_ms' | 'custo_estimado'
type Filtros = { cache: string; provedor: string; modelo: string; status: string; status_chamada: string }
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
}

export function GenAiAnalyticsDashboard({
  periodo,
  onSessionExpired,
}: {
  periodo: Periodo
  onSessionExpired?: () => void
}) {
  const [summaryState, setSummaryState] = useState<AsyncValue<ResumoAnalyticsGenAi>>({ key: null, data: null, error: '' })
  const [historyState, setHistoryState] = useState<AsyncValue<PaginaPerguntasAnalyticsGenAi> & { filterKey: string | null }>({ key: null, filterKey: null, data: null, error: '' })
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState<Filtros>({ cache: '', provedor: '', modelo: '', status: '', status_chamada: '' })
  const [chartMetric, setChartMetric] = useState<MetricaGrafico>('perguntas')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const summaryKey = `${periodo}:${retry}`
  const filterKey = JSON.stringify({ periodo, filters })
  const historyKey = JSON.stringify({ periodo, page, filters, retry })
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
    void obterResumoAnalyticsGenAi(periodo, controller.signal)
      .then((data) => { if (active) setSummaryState({ key: summaryKey, data, error: '' }) })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        setSummaryState({ key: summaryKey, data: null, error: messageForError(error, onSessionExpired) })
      })
    return () => { active = false; controller.abort() }
  }, [periodo, retry, summaryKey, onSessionExpired])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    void obterPerguntasAnalyticsGenAi({
      periodoDias: periodo,
      pagina: page,
      tamanhoPagina: PAGE_SIZE,
      ...filters,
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
  }, [periodo, page, filters, retry, filterKey, historyKey, onSessionExpired])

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

  return (
    <div className="genai-analytics" aria-label="Painel de uso do Chatbot">
      <section className="genai-metrics" aria-label="Resumo do Chatbot">
        {summaryLoading ? <MetricSkeletons /> : summaryError ? (
          <div className="genai-state genai-state--error" role="alert">
            <h2>Não foi possível carregar o resumo.</h2><p>{summaryError}</p>
            <button type="button" className="button button-outline" onClick={retryAll}>Tentar novamente</button>
          </div>
        ) : summary ? <SummaryMetrics summary={summary} /> : null}
      </section>

      <section className="analytics-chart-panel genai-trend-panel" aria-labelledby="genai-trend-title">
        <div className="analytics-section-heading genai-panel-heading">
          <div><p className="eyebrow">USO DO MODELO</p><h2 id="genai-trend-title">Evolução diária</h2></div>
          <span>Últimos {periodo} dias · mesmo recorte do histórico</span>
        </div>
        <div className="genai-chart-controls" role="group" aria-label="Métrica do gráfico">
          <button type="button" aria-pressed={chartMetric === 'perguntas'} onClick={() => setChartMetric('perguntas')}>Perguntas</button>
          <button type="button" aria-pressed={chartMetric === 'latencia_p95_ms'} onClick={() => setChartMetric('latencia_p95_ms')}>{chartTitle('latencia_p95_ms')}</button>
          <button type="button" aria-pressed={chartMetric === 'custo_estimado'} onClick={() => setChartMetric('custo_estimado')}>{chartTitle('custo_estimado')}</button>
        </div>
        {summaryLoading ? <div className="genai-chart-skeleton" aria-label="Carregando evolução" /> : summaryError ? (
          <p className="genai-muted">A evolução estará disponível quando o resumo carregar.</p>
        ) : summary?.evolucao.length ? (
          <DailyChart key={chartMetric} summary={summary} metric={chartMetric} />
        ) : <p className="genai-empty">Não há perguntas neste período.</p>}
      </section>

      <section className="analytics-panel genai-models-panel" aria-labelledby="genai-models-title">
        <div className="analytics-section-heading genai-panel-heading">
          <div><p className="eyebrow">CONSUMO POR PROVEDOR</p><h2 id="genai-models-title">Uso por modelo</h2></div>
        </div>
        {summaryLoading ? <div className="genai-table-skeleton" aria-label="Carregando modelos" /> : summaryError ? (
          <p className="genai-muted">O consumo por modelo estará disponível quando o resumo carregar.</p>
        ) : models.length ? (
          <div className="genai-table-scroll">
            <table className="genai-table">
              <thead><tr><th scope="col">Provedor e modelo</th><th scope="col">Chamadas</th><th scope="col">Tokens de entrada</th><th scope="col">Tokens de saída</th><th scope="col">Estimativa no plano pago</th></tr></thead>
              <tbody>{models.map((model) => (
                <tr key={`${model.provedor}-${model.modelo}`}>
                  <td><strong className="genai-model-name genai-wrap-value">{model.modelo}</strong><small>{model.provedor}</small></td>
                  <td>{FORMAT_NUMBER.format(model.chamadas)}<AttemptFailureNote failures={model.falhas_modelo} /></td>
                  <td><TokenUsage value={model.tokens_entrada} known={model.tentativas_com_tokens_entrada} total={model.chamadas} /></td>
                  <td><TokenUsage value={model.tokens_saida} known={model.tentativas_com_tokens_saida} total={model.chamadas} /></td>
                  <td><PaidEstimate value={model.referencia_paga} known={model.chamadas_com_referencia} total={model.chamadas} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="genai-empty">Nenhuma chamada ao modelo neste período.</p>}
      </section>

      <section className="analytics-panel genai-history-panel" aria-labelledby="genai-history-title">
        <div className="genai-history-heading">
          <div><p className="eyebrow">RASTREAMENTO</p><h2 id="genai-history-title">Histórico de perguntas</h2></div>
          <span>{FORMAT_NUMBER.format(total)} {total === 1 ? 'registro' : 'registros'} · mais recentes primeiro</span>
        </div>
        <div className="genai-filters" aria-label="Filtros do histórico">
          <label>Modelo<select disabled={filters.cache === 'sim'} value={filters.modelo} onChange={(event) => updateFilter('modelo', event.target.value)}><option value="">Todos</option>{modelOptions.map((model) => <option key={model} value={model}>{model}</option>)}</select></label>
          <label>Status da pergunta<select value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}><option value="">Todos</option><option value="concluida_sem_falhas">Concluída sem falhas</option><option value="concluida_com_falhas">Concluída com falhas</option><option value="erro">Erro</option><option value="timeout">Tempo esgotado</option><option value="cancelada">Cancelada</option></select></label>
          <label>Status das chamadas<select disabled={filters.cache === 'sim'} value={filters.status_chamada} onChange={(event) => updateFilter('status_chamada', event.target.value)}><option value="">Todos</option><option value="sucesso">Com sucesso</option><option value="erro">Com erro</option><option value="timeout">Com tempo esgotado</option></select></label>
          <label>Cache<select value={filters.cache} onChange={(event) => updateFilter('cache', event.target.value)}><option value="">Todos</option><option value="sim">Atendida pelo cache</option><option value="nao">Sem uso do cache</option></select></label>
          <label>Provedor<select disabled={filters.cache === 'sim'} value={filters.provedor} onChange={(event) => updateFilter('provedor', event.target.value)}><option value="">Todos</option>{[...new Set(models.map((item) => item.provedor))].map((provider) => <option key={provider} value={provider}>{provider}</option>)}</select></label>
        </div>
        {historyError && !history.length ? (
          <div className="genai-state genai-state--error" role="alert"><h3>Não foi possível carregar o histórico.</h3><p>{historyError}</p><button type="button" className="button button-outline" onClick={retryAll}>Tentar novamente</button></div>
        ) : historyLoading && !history.length ? <HistorySkeleton /> : history.length ? (
          <>
            <div className="genai-table-scroll genai-history-table-wrap">
              <table className="genai-table genai-history-table">
                <thead><tr><th scope="col">Data e hora · ID</th><th scope="col">Modelo</th><th scope="col">Status da pergunta</th><th scope="col">Status das chamadas</th><th scope="col">Atendida pelo cache</th><th scope="col">Duração</th><th scope="col">Tokens de entrada</th><th scope="col">Tokens de saída</th><th scope="col">Estimativa no plano pago</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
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
        ) : <p className="genai-empty">{hasFilters(filters) ? 'Nenhuma pergunta corresponde a estes filtros.' : 'Nenhuma pergunta neste período.'}</p>}
      </section>

      {selectedId && <PerguntaDetailDialog key={selectedId} requestId={selectedId} onClose={() => setSelectedId(null)} onSessionExpired={onSessionExpired} />}
    </div>
  )
}

function SummaryMetrics({ summary }: { summary: ResumoAnalyticsGenAi }) {
  const { metricas } = summary
  const precision = metricas.precisao
  const clean = metricas.sem_falhas ?? metricas.sucessos
  const cost = metricas.custo_estimado
  const costDetail = costCoverage(cost.valor, cost.tentativas_com_custo, cost.tentativas_total)
  const freeTier = costDetail === 'Cota gratuita'
  const { paidEquivalent, showPaidEquivalent, coveredCalls } = getPaidReference(summary)
  const costText = paidEquivalent !== null && paidEquivalent > 0 && paidEquivalent < 0.0001
    ? '< US$ 0,0001'
    : paidEquivalent === null ? '—' : formatCost(paidEquivalent, 'USD', 4)
  const costSubtitle = showPaidEquivalent && cost.valor === 0
    ? `Na cota gratuita: US$ 0,00${coveredCalls < cost.tentativas_total ? ' · Estimativa parcial' : ''}`
    : showPaidEquivalent ? `${coveredCalls} de ${cost.tentativas_total} chamadas com referência`
    : cost.tentativas_total === 0 ? 'Sem chamadas ao modelo' : 'Estimativa indisponível'
  const costHelp = <>
    {showPaidEquivalent ? <>
      <p>Soma das estimativas diárias pelas tarifas públicas dos modelos. Cobertura: {coveredCalls} de {cost.tentativas_total} chamadas.</p>
      <p>Chamadas dentro da cota gratuita custam US$ 0,00. Consulte o provedor para conferir a cobrança da conta.</p>
    </> : <>
    <p>{freeTier
      ? 'As chamadas deste período usaram a cota gratuita configurada. Dentro dessa cota, o custo é US$ 0,00.'
      : 'O custo é estimado pelas tarifas configuradas para os modelos usados no período.'}</p>
    </>}
  </>
  const timeHelp = <>
    <p><b>Tempo mediano</b> indica em quanto tempo pelo menos metade das perguntas recebeu resposta.</p>
    <p><b>95% em até</b> indica o tempo suficiente para responder a pelo menos 95% das perguntas. O gráfico calcula esse valor por dia.</p>
    <p>Os dois tempos consideram apenas respostas concluídas com sucesso.</p>
  </>
  const sampleSize = metricas.latencia.base
  return (
    <div className="genai-metrics-grid">
      <Metric label="Perguntas" value={FORMAT_NUMBER.format(metricas.perguntas)} detail={`${FORMAT_NUMBER.format(metricas.chamadas_modelo)} chamadas ao modelo`} help="Total de perguntas finalizadas no período. Uma pergunta pode acionar o modelo mais de uma vez." />
      <Metric label="Tempo mediano" value={formatDuration(metricas.latencia.p50_ms)} detail={metricas.latencia.p95_ms === null ? 'Sem tempos registrados' : `95% em até ${formatDuration(metricas.latencia.p95_ms)} · ${FORMAT_NUMBER.format(sampleSize)} ${sampleSize === 1 ? 'resposta' : 'respostas'}`} help={timeHelp} />
      <Metric label="Respostas sem falhas" value={formatRate(clean.taxa)} detail={`${FORMAT_NUMBER.format(clean.quantidade)} de ${FORMAT_NUMBER.format(clean.base)} sem falhas`} help="Percentual de perguntas concluídas sem erro ou timeout em nenhuma chamada ao modelo. Perguntas atendidas pelo cache também contam quando concluídas." />
      <Metric label="Precisão verificada" value={precision?.base ? formatRate(precision.taxa) : '—'}
        detail={precision?.base ? `${FORMAT_NUMBER.format(precision.quantidade)} de ${FORMAT_NUMBER.format(precision.base)} resultados conferidos` : 'Sem resultados avaliados'}
        help="Compara as colunas e linhas retornadas pelo modelo com uma consulta de referência. Uma divergência conta mesmo se a referência recuperar a resposta. Inclui verificações feitas na hora e revisões posteriores de consultas do período. A redação fica fora da avaliação." />
      <Metric label="Cache" value={formatRate(metricas.cache.taxa)} detail={`${FORMAT_NUMBER.format(metricas.cache.acertos)} de ${FORMAT_NUMBER.format(metricas.cache.base)} perguntas atendidas`} tone="cool" help="Percentual de perguntas que reutilizaram uma resposta recente, poupando novas chamadas ao modelo." />
      <Metric label="Estimativa no plano pago" value={costText} detail={costSubtitle} tone="gold" help={costHelp} />
    </div>
  )
}

function Metric({ label, value, detail, tone = '', help }: { label: string; value: string; detail: string; tone?: string; help: ReactNode }) {
  return <article className={`genai-metric genai-metric--with-help ${tone ? `genai-metric--${tone}` : ''}`}>
    <span>{label}</span><strong>{value}</strong><small>{detail}</small>
    <details className="genai-metric-help">
      <summary aria-label={`Entender a métrica ${label}`}>?</summary>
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

function DailyChart({ summary, metric }: { summary: ResumoAnalyticsGenAi; metric: MetricaGrafico }) {
  const [activePoint, setActivePoint] = useState<{ date: string; value: string; left: number; top: number } | null>(null)
  const data = metric === 'custo_estimado' ? summary.evolucao.map((day) => ({
    ...day, custo_estimado: day.referencia_paga ?? null, moeda: 'USD',
  })) : summary.evolucao
  const available = data.filter((point) => point[metric] !== null)
  if (!available.length) return <p className="genai-empty">Não há valores disponíveis para esta métrica neste período.</p>
  const max = Math.max(...available.map((point) => point[metric] as number)) || 1
  const coordinates = data.map((point, index) => {
    const value = point[metric]
    if (value === null) return null
    const x = data.length === 1 ? 12 : 12 + index / (data.length - 1) * 576
    const y = 154 - value / max * 130
    return { point: `${x},${y}`, x, y, key: point.data, value }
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
  const visibleSegments = segments.filter((segment) => segment.length > 0)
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
      <svg className="genai-daily-chart" viewBox="0 0 600 180" role="group" aria-label={`${chartTitle(metric)} por dia, de ${first} a ${last}`}>
        {[24, 67, 110, 154].map((y) => <line key={y} x1="12" x2="588" y1={y} y2={y} />)}
        {visibleSegments.map((segment, index) => <polyline key={index} points={segment.join(' ')} />)}
        {coordinates.map((coordinate) => {
          if (!coordinate) return null
          const date = FORMAT_DATE.format(new Date(`${coordinate.key}T12:00:00`))
          const value = valueFor(coordinate.value)
          const showPoint = (target: SVGCircleElement) => {
            const point = target.getBoundingClientRect()
            const chart = target.ownerSVGElement!.getBoundingClientRect()
            setActivePoint({
              date, value,
              left: point.left + point.width / 2 - chart.left,
              top: Math.max(0, point.top - chart.top - 54),
            })
          }
          return <g key={coordinate.key}>
            <circle cx={coordinate.x} cy={coordinate.y} r="2.5" aria-hidden="true" />
            <circle className="genai-chart-point-hit" cx={coordinate.x} cy={coordinate.y} r="8" tabIndex={0}
              aria-label={`${date}: ${value}`}
              onPointerEnter={(event) => showPoint(event.currentTarget)}
              onPointerLeave={() => setActivePoint(null)}
              onFocus={(event) => showPoint(event.currentTarget)}
              onBlur={() => setActivePoint(null)}
              onKeyDown={(event) => { if (event.key === 'Escape') setActivePoint(null) }} />
          </g>
        })}
      </svg>
      {activePoint && <div className="genai-chart-tooltip" aria-hidden="true"
        style={{ left: `clamp(0px, ${activePoint.left - 67}px, calc(100% - 134px))`, top: activePoint.top }}>
        <span>{activePoint.date}</span><strong>{activePoint.value}</strong>
      </div>}
      <div className="analytics-chart-dates"><span>{first}</span><span>{last}</span></div>
      <details className="genai-chart-values"><summary>Valores diários para leitura</summary><div>{data.map((point) => <span key={point.data}>{FORMAT_DATE.format(new Date(`${point.data}T12:00:00`))}<b>{valueFor(point[metric])}</b></span>)}</div></details>
    </div>
  )
}

function HistoryTableRow({ item, onOpen }: { item: PerguntaAnalyticsGenAi; onOpen: () => void }) {
  return <tr>
    <td>{FORMAT_DATE_TIME.format(new Date(item.iniciada_em))}<small className="genai-request-id">{item.request_id}</small></td>
    <td className="genai-wrap-value">{item.modelos?.join(', ') || 'Sem chamada'}</td>
    <td><StatusBadge status={item.status} failures={item.falhas_modelo} /></td>
    <td><CallStatuses item={item} /></td>
    <td>{item.cache_hit ? 'Sim' : 'Não'}</td>
    <td>{formatDuration(item.duracao_ms)}</td>
    <td><TokenUsage value={item.tokens_entrada} known={item.tentativas_com_tokens_entrada} total={item.chamadas_modelo} /></td>
    <td><TokenUsage value={item.tokens_saida} known={item.tentativas_com_tokens_saida} total={item.chamadas_modelo} /></td>
    <td><PaidEstimate value={item.referencia_paga} known={item.chamadas_com_referencia} total={item.chamadas_modelo} /></td>
    <td><button type="button" className="genai-detail-button" onClick={onOpen}>Ver detalhes</button></td>
  </tr>
}

function HistoryCard({ item, onOpen }: { item: PerguntaAnalyticsGenAi; onOpen: () => void }) {
  return <article className="genai-history-card">
    <div className="genai-history-card-top"><span className="genai-request-id">{item.request_id}</span><StatusBadge status={item.status} failures={item.falhas_modelo} /></div>
    <p className="genai-history-route">Atendida pelo cache: {item.cache_hit ? 'Sim' : 'Não'}</p>
    <p className="genai-history-route">Modelo: {item.modelos?.join(', ') || 'Sem chamada'}</p>
    <div className="genai-history-route">Status das chamadas <CallStatuses item={item} /></div>
    <div className="genai-history-card-meta"><span>{FORMAT_DATE_TIME.format(new Date(item.iniciada_em))}</span><span>{formatDuration(item.duracao_ms)}</span></div>
    <div className="genai-history-card-meta">
      <span>Entrada: <TokenUsage value={item.tokens_entrada} known={item.tentativas_com_tokens_entrada} total={item.chamadas_modelo} /></span>
      <span>Saída: <TokenUsage value={item.tokens_saida} known={item.tentativas_com_tokens_saida} total={item.chamadas_modelo} /></span>
    </div>
    <div className="genai-history-card-meta"><span>Estimativa no plano pago</span><span><PaidEstimate value={item.referencia_paga} known={item.chamadas_com_referencia} total={item.chamadas_modelo} /></span></div>
    <button type="button" className="genai-detail-button" onClick={onOpen}>Ver detalhes</button>
  </article>
}

function StatusBadge({ status, failures = 0 }: { status: StatusPerguntaGenAi; failures?: number }) {
  const recovered = status === 'sucesso' && failures > 0
  const label = recovered ? 'Concluída com falhas' : status === 'sucesso' ? 'Concluída' : STATUS_LABEL[status]
  return <span className={`genai-status genai-status--${recovered ? 'recovered' : status}`}><i aria-hidden="true" />{label}</span>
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

function AttemptFailureNote({ failures = 0 }: { failures?: number }) {
  if (!failures) return null
  return <small className="genai-attempt-failure">{failures} {failures === 1 ? 'chamada com falha' : 'chamadas com falha'}</small>
}

function HistorySkeleton() {
  return <div className="genai-history-skeleton" aria-label="Carregando histórico">{Array.from({ length: 5 }, (_, index) => <span className="genai-skeleton" key={index} />)}</div>
}

function PerguntaDetailDialog({
  requestId,
  onClose,
  onSessionExpired,
}: {
  requestId: string
  onClose: () => void
  onSessionExpired?: () => void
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
    void obterDetalhePerguntaAnalyticsGenAi(requestId, controller.signal)
      .then((value) => { if (active) setDetailState({ key: detailKey, data: value, error: '' }) })
      .catch((failure: unknown) => {
        if (!active || controller.signal.aborted) return
        setDetailState({ key: detailKey, data: null, error: messageForError(failure, onSessionExpired) })
      })
    return () => { active = false; controller.abort() }
  }, [requestId, retry, detailKey, onSessionExpired])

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
  return <div className="genai-detail-content">
    <section className="genai-detail-section">
      <h3>Contexto e verificação</h3>
      {detail.pergunta_referencia && <p className="genai-stage-note"><strong>Pergunta de referência</strong><br />{detail.pergunta_referencia}</p>}
      <p className="genai-muted">
        {checks.length
          ? `${matches} ${matches === 1 ? 'comparação compatível' : 'comparações compatíveis'} e ${divergences} ${divergences === 1 ? 'divergência' : 'divergências'} com os dados de referência.`
          : 'Sem verificação de precisão registrada para esta resposta.'}
      </p>
      <p className="genai-muted">A comparação cobre os dados retornados. A conversa original e a avaliação da clareza do texto ficam fora deste painel.</p>
    </section>
    <div className="genai-detail-summary">
      <DetailSummary label="Iniciada" value={formatDateTimeNullable(detail.iniciada_em)} />
      <article><span>Status da pergunta</span><div><StatusBadge status={detail.status} failures={detail.tentativas.filter((attempt) => attempt.status !== 'sucesso').length} /></div></article>
      <DetailSummary label="Duração total" value={formatDuration(detail.duracao_total_ms)} />
      <DetailSummary label="Origem" value={detail.origem ? sourceText(detail.origem) : 'Indisponível'} />
    </div>
    {Object.keys(detail.filtros).length > 0 && <section className="genai-detail-section"><h3>Filtros aplicados</h3><div className="genai-filter-values">{Object.entries(detail.filtros).map(([key, value]) => <span key={key}>{filterLabel(key)}: {displayValue(value)}</span>)}</div></section>}
    <section className="genai-detail-section"><h3>Etapas</h3>{detail.cache_hit && <p className="genai-stage-note">Servido do cache · sem chamadas ao modelo.</p>}
      {detail.etapas.length ? <ul className="genai-stage-list">{detail.etapas.map((stage, index) => <li key={`${stage.nome}-${index}`}><span>{stageLabel(stage.nome)} <small>{statusText(stage.status)}</small></span>{stage.nome !== 'validacao_referencia_retroativa' && <b>{formatDuration(stage.duracao_ms)}</b>}</li>)}</ul> : <p className="genai-muted">Sem etapas registradas.</p>}
    </section>
    <section className="genai-detail-section"><h3>Chamadas ao modelo e fallbacks</h3>{detail.tentativas.length ? <div className="genai-attempt-list">{detail.tentativas.map((attempt, index) => <article key={`${attempt.provedor}-${attempt.modelo}-${index}`}>
      <div><strong>{attempt.provedor} · <span className="genai-wrap-value">{attempt.modelo}</span></strong><StatusText status={attempt.status} /></div>
      <p>{formatDuration(attempt.duracao_ms)} · {formatNullableNumber(attempt.tokens_entrada)} tokens de entrada · {formatNullableNumber(attempt.tokens_saida)} de saída</p>
      <p>{formatCost(attempt.custo_estimado, attempt.moeda)}{attempt.codigo_erro ? ` · ${attempt.codigo_erro}` : ''}</p>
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
function costCoverage(value: number | null, known: number, total: number): string {
  if (total === 0) return 'Sem chamadas ao modelo'
  if (value === null || known === 0) return ''
  if (value === 0 && known === total) return 'Cota gratuita'
  return `${FORMAT_NUMBER.format(known)} de ${FORMAT_NUMBER.format(total)} chamadas com estimativa`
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

function chartTitle(metric: MetricaGrafico): string { return metric === 'perguntas' ? 'Perguntas' : metric === 'latencia_p95_ms' ? 'Tempo (95%)' : 'Estimativa no plano pago' }
function statusText(status: string): string { return STATUS_LABEL[status as StatusPerguntaGenAi] ?? status }
function sourceText(source: string): string { return ({ gold: 'Dados do catálogo', platform: 'Ajuda do CineData', semantic: 'Busca semântica', mixed: 'Dados e busca semântica' })[source] ?? source }
function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    agente: 'Processamento da pergunta',
    cache: 'Consulta ao cache',
    geracao_modelo: 'Resposta do modelo',
    geracao_sql: 'Geração da consulta',
    execucao_gold: 'Execução no banco de dados',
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
