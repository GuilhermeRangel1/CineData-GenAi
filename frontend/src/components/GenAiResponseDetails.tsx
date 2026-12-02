import { useEffect, useId, useState } from 'react'
import { ErroDaApi, obterDetalheMinhaRespostaGenAi } from '../api/client'
import type { DetalheMinhaRespostaGenAi } from '../types/api'
import './GenAiResponseDetails.css'

export function GenAiResponseDetails({ requestId, isAdmin = false, onSessionExpired }: { requestId: string; isAdmin?: boolean; onSessionExpired?: () => void }) {
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const [result, setResult] = useState<{ key: string | null; details: DetalheMinhaRespostaGenAi | null; error: string }>({ key: null, details: null, error: '' })
  const [retry, setRetry] = useState(0)
  const resultKey = `${requestId}:${retry}`
  const loading = expanded && result.key !== resultKey
  const details = result.key === resultKey ? result.details : null
  const error = result.key === resultKey ? result.error : ''

  useEffect(() => {
    if (!expanded) return
    const controller = new AbortController()
    let active = true
    void obterDetalheMinhaRespostaGenAi(requestId, controller.signal)
      .then((details) => { if (active) setResult({ key: resultKey, details, error: '' }) })
      .catch((failure: unknown) => {
        if (!active || controller.signal.aborted) return
        if (failure instanceof ErroDaApi && failure.status === 401) {
          onSessionExpired?.()
          setResult({ key: resultKey, details: null, error: 'Sua sessão expirou. Entre novamente para ver os detalhes.' })
        } else if (failure instanceof ErroDaApi && failure.status === 404) {
          setResult({ key: resultKey, details: null, error: 'Os detalhes desta resposta não estão disponíveis.' })
        } else if (failure instanceof ErroDaApi && failure.status === 503) {
          setResult({ key: resultKey, details: null, error: 'Os detalhes estão temporariamente indisponíveis. Tente novamente.' })
        } else {
          setResult({ key: resultKey, details: null, error: failure instanceof Error ? failure.message : 'Não foi possível carregar os detalhes.' })
        }
      })
    return () => { active = false; controller.abort() }
  }, [expanded, requestId, retry, resultKey, onSessionExpired])

  function toggleDetails() {
    if (!expanded) setRetry((value) => value + 1)
    setExpanded((value) => !value)
  }

  async function copyRequestId() {
    try {
      const writeText = window.navigator.clipboard?.writeText
      if (!writeText) throw new Error('Clipboard API unavailable')
      await writeText.call(window.navigator.clipboard, requestId)
      setCopyStatus('ID copiado. Cole na busca do histórico administrativo.')
    } catch {
      setCopyStatus('Não foi possível copiar automaticamente. Selecione e copie o ID: ' + requestId)
    }
  }

  return (
    <section className="genai-own-details">
      {isAdmin && <><div className="genai-own-request-id"><span>ID da resposta <code>{requestId}</code></span><button type="button" onClick={() => void copyRequestId()}>Copiar ID da resposta</button></div>
      <p className="genai-own-copy-status" aria-live="polite">{copyStatus}</p></>}
      <button type="button" className="genai-own-details-trigger" aria-expanded={expanded} aria-controls={expanded ? panelId : undefined} onClick={toggleDetails}>
        Detalhes da resposta <span aria-hidden="true">{expanded ? '−' : '+'}</span>
      </button>
      {expanded && <div className="genai-own-details-body" id={panelId}>
        {loading ? <p role="status">Carregando detalhes…</p> : error ? <div role="alert"><p>{error}</p>{!error.includes('sessão') && <button type="button" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</button>}</div> : details ? <OwnDetails details={details} /> : null}
      </div>}
    </section>
  )
}

function OwnDetails({ details }: { details: DetalheMinhaRespostaGenAi }) {
  const filters = details.filtros ? Object.entries(details.filtros).filter(([, value]) => value !== null && value !== undefined && value !== '') : []
  return <>
    <dl className="genai-own-details-grid">
      <div><dt>Tempo de resposta</dt><dd>{details.duracao_ms === null ? 'Indisponível' : details.duracao_ms < 1000 ? `${details.duracao_ms} ms` : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(details.duracao_ms / 1000)} s`}</dd></div>
      <div><dt>Origem da resposta</dt><dd>{sourceLabel(details.origem)}</dd></div>
      <div><dt>Resultados da consulta</dt><dd>{details.linhas_retornadas === null ? 'Indisponível' : new Intl.NumberFormat('pt-BR').format(details.linhas_retornadas)}</dd></div>
      {filters.length > 0 && <div className="genai-own-filter-list"><dt>Filtros aplicados</dt><dd>{filters.map(([key, value]) => <span key={key}>{filterLabel(key)}: {displayValue(value)}</span>)}</dd></div>}
    </dl>
    {details.sql_executado ? <details className="genai-own-sql"><summary>Ver SQL executado</summary><p>Valores literais podem estar ocultados por privacidade.</p><pre>{details.sql_executado}</pre></details> : <p className="genai-own-no-sql">Sem SQL executado para esta resposta.</p>}
  </>
}

function sourceLabel(source: string | null): string {
  if (!source) return 'Indisponível'
  return ({ gold: 'Dados do catálogo', platform: 'Ajuda do CineData', semantic: 'Busca semântica', mixed: 'Dados e busca semântica' })[source] ?? source
}

function filterLabel(key: string): string {
  const labels: Record<string, string> = { metric: 'Métrica', unit: 'Unidade', period: 'Período', population: 'Registros considerados', limit: 'Limite' }
  return labels[key] ?? key.replaceAll('_', ' ').replace(/^./, (letter) => letter.toLocaleUpperCase('pt-BR'))
}

function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(displayValue).join(', ')
  if (typeof value === 'object' && value !== null) return Object.values(value).map(displayValue).join(', ')
  return String(value)
}
