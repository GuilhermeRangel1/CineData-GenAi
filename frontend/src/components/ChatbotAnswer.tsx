import { useState } from 'react'
import type { RespostaGenAi } from '../types/api'
import { baixarResultadoCsv } from './chatbotExport'
import { ChatbotResultChart, temGraficoDeResultado } from './ChatbotResultChart'
import { GenAiResponseDetails } from './GenAiResponseDetails'
import { colunasVisiveis, formatarCelula, observacaoResultado, rotuloColuna, textoParaExibicao, tituloResultado } from './chatbotPresentation'
import './ChatbotAnswer.css'

type ChatbotAnswerProps = {
  resposta: RespostaGenAi
  isAdmin: boolean
  isAuthenticated: boolean
  onSessionExpired?: () => void
}

export function ChatbotAnswer({ resposta, isAdmin, isAuthenticated, onSessionExpired }: ChatbotAnswerProps) {
  const { metadata, rows, insights = [] } = resposta
  const columns = colunasVisiveis(metadata.columns)
  const title = tituloResultado(metadata)
  const note = observacaoResultado(metadata)
  const hasChart = temGraficoDeResultado(metadata, rows)
  const isHelp = metadata.source === 'platform'
  const hasNoResults = rows.length === 0 && !isHelp
  const answerText = textoParaExibicao(resposta.answer)
  const [copyStatus, setCopyStatus] = useState('')

  async function copyAnswer() {
    try {
      const writeText = window.navigator.clipboard?.writeText
      if (!writeText) throw new Error('Clipboard API unavailable')
      await writeText.call(window.navigator.clipboard, answerText)
      setCopyStatus('Resposta copiada.')
    } catch {
      setCopyStatus('Não foi possível copiar a resposta automaticamente.')
    }
  }

  return (
    <div className={`chatbot-result chatbot-result--conversation${isHelp ? ' chatbot-result--help' : ''}${hasNoResults ? ' chatbot-result--empty' : ''}`} aria-label={isHelp ? 'Ajuda do CineData' : hasNoResults ? 'Resposta sem resultados' : 'Resposta do chatbot'}>
      {isHelp && <p className="chatbot-result-kind"><span className="chatbot-desktop-label">Ajuda do CineData</span><span className="chatbot-mobile-label">Resposta de ajuda</span></p>}
      {hasNoResults && <p className="chatbot-result-kind">Nenhum resultado</p>}
      {answerText.trim() && (
        <div className="chatbot-result-answer-wrap">
          <p className="chatbot-result-answer">{answerText}</p>
          {isHelp && <p className="chatbot-mobile-label chatbot-mobile-source">Recursos do CineData</p>}
          {!isHelp && rows.length > 0 && <p className="chatbot-mobile-label chatbot-mobile-source">{rows.length} {rows.length === 1 ? 'registro' : 'registros'}</p>}
          <div className="chatbot-answer-actions">
            <button className="chatbot-copy-answer" type="button" onClick={() => void copyAnswer()}>
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect x="7" y="6" width="9" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M13 6V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H7" stroke="currentColor" strokeWidth="1.5" />
              </svg>
              Copiar resposta
            </button>
            <span className="chatbot-copy-answer-status" role="status">{copyStatus}</span>
          </div>
        </div>
      )}
      {rows.length > 0 && !hasChart && (
        <div className="chatbot-result-heading">
          <h3>{title}</h3>
        </div>
      )}
      <ChatbotResultChart metadata={metadata} rows={rows} />
      {insights.length > 0 && (
        <section className="chatbot-insights" aria-label="Insights sobre os dados">
          <span>Insights</span>
          <ul>{insights.map((insight) => <li key={insight}>{textoParaExibicao(insight)}</li>)}</ul>
        </section>
      )}
      {rows.length > 0 && columns.length > 0 && (
        hasChart
          ? <details className="chatbot-result-data">
              <summary>Ver dados em tabela <span>{rows.length} {rows.length === 1 ? 'resultado' : 'resultados'}</span></summary>
              <ResultTable title={title} metadata={metadata} columns={columns} rows={rows} showCount={false} />
            </details>
          : <section className="chatbot-result-data is-open" aria-label="Dados da resposta">
              <ResultTable title={title} metadata={metadata} columns={columns} rows={rows} showCount />
            </section>
      )}
      {rows.length > 0 && columns.length === 0 && <p className="chatbot-result-note">Não há detalhes para mostrar nesta resposta.</p>}
      {hasNoResults && !resposta.answer && <p className="chatbot-result-note">Não encontrei resultados. Tente perguntar de outro jeito.</p>}
      {!isHelp && metadata.truncated && <p className="chatbot-result-note">Exibindo os primeiros {rows.length} resultados.</p>}
      {!isHelp && note && <p className="chatbot-result-note">{note}</p>}
      {isAuthenticated && metadata.request_id && <GenAiResponseDetails requestId={metadata.request_id} isAdmin={isAdmin} onSessionExpired={onSessionExpired} />}
    </div>
  )
}

function ResultTable({ title, metadata, columns, rows, showCount }: {
  title: string
  metadata: RespostaGenAi['metadata']
  columns: string[]
  rows: Array<Record<string, unknown>>
  showCount: boolean
}) {
  return (
    <>
      <div className="chatbot-result-data-heading">
        {showCount && <span>{rows.length} {rows.length === 1 ? 'resultado' : 'resultados'}</span>}
        <button className="chatbot-export-csv" type="button" onClick={() => baixarResultadoCsv({ titulo: title, metadata, columns, rows })}>
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5v9m0 0 3.5-3.5M10 11.5 6.5 8M3.5 13v2.5c0 .55.45 1 1 1h11c.55 0 1-.45 1-1V13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Baixar CSV
        </button>
      </div>
      <div className="chatbot-result-table-wrap">
        <table className="chatbot-result-table">
          <thead><tr>{columns.map((column) => <th key={column} scope="col">{rotuloColuna(column, metadata)}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {columns.map((column) => (
                  <td key={column} className={typeof row[column] === 'number' ? 'chatbot-result-number' : undefined}>
                    {metadata.query_id === 'Q43' && column === 'receita_brl' && row[column] == null
                      ? 'Não informada'
                      : formatarCelula(column, row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
