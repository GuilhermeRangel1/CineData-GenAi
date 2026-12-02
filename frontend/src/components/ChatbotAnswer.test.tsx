import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RespostaGenAi } from '../types/api'
import { ChatbotAnswer } from './ChatbotAnswer'

vi.mock('./ChatbotResultChart', () => ({
  ChatbotResultChart: () => <div aria-label="Gráfico de resultado" />,
  temGraficoDeResultado: (metadata: RespostaGenAi['metadata']) => metadata.query_id === 'Q01',
}))

vi.mock('./GenAiResponseDetails', () => ({
  GenAiResponseDetails: () => <button type="button">Detalhes da resposta</button>,
}))

vi.mock('./chatbotExport', () => ({
  baixarResultadoCsv: vi.fn(),
}))

function makeResponse(overrides: Partial<RespostaGenAi> = {}): RespostaGenAi {
  return {
    status: 'success',
    answer: 'Resposta clara sobre filmes.',
    rows: [{ titulo: 'Filme A' }],
    insights: [],
    metadata: {
      source: 'gold',
      query_id: null,
      metric: null,
      unit: null,
      period: null,
      population: null,
      limitations: null,
      columns: ['titulo'],
      row_count: 1,
      truncated: false,
      tool_calls: 1,
      cached: false,
    },
    ...overrides,
  }
}

describe('ChatbotAnswer', () => {
  it('copia a resposta e anuncia o resultado para tecnologia assistiva', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ChatbotAnswer resposta={makeResponse()} isAdmin={false} isAuthenticated={false} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copiar resposta' }))

    expect(writeText).toHaveBeenCalledWith('Resposta clara sobre filmes.')
    expect(await screen.findByRole('status')).toHaveTextContent('Resposta copiada.')
  })

  it('coloca a exportação CSV junto à tabela e exibe a contagem uma única vez', () => {
    render(<ChatbotAnswer resposta={makeResponse()} isAdmin={false} isAuthenticated={false} />)
    expect(screen.getByText('1 resultado')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Baixar CSV' })).toBeInTheDocument()
  })

  it('mantém a exportação junto da tabela recolhida sem repetir a contagem do gráfico', () => {
    const response = makeResponse({
      metadata: { ...makeResponse().metadata, query_id: 'Q01' },
    })
    render(<ChatbotAnswer resposta={response} isAdmin={false} isAuthenticated={false} />)
    const details = screen.getByText(/Ver dados em tabela/).closest('details')
    expect(details).not.toBeNull()
    expect(within(details as HTMLElement).getAllByText('1 resultado')).toHaveLength(1)
    expect(within(details as HTMLElement).getByRole('button', { name: 'Baixar CSV' })).toBeInTheDocument()

    fireEvent.click(screen.getByText(/Ver dados em tabela/))

    expect(within(details as HTMLElement).getAllByText('1 resultado')).toHaveLength(1)
    expect(within(details as HTMLElement).getByRole('button', { name: 'Baixar CSV' })).toBeInTheDocument()
  })

  it('distingue uma resposta de ajuda e uma consulta sem resultados', () => {
    const help = makeResponse({
      answer: 'O CineData ajuda a explorar informações de filmes.',
      rows: [],
      metadata: { ...makeResponse().metadata, source: 'platform', columns: [], row_count: 0, tool_calls: 0 },
    })
    const empty = makeResponse({
      answer: 'Não encontrei filmes com esse filtro.',
      rows: [],
      metadata: { ...makeResponse().metadata, columns: [], row_count: 0 },
    })
    const { rerender } = render(<ChatbotAnswer resposta={help} isAdmin={false} isAuthenticated={false} />)
    expect(screen.getByLabelText('Ajuda do CineData')).toBeInTheDocument()
    expect(screen.getByText('Ajuda do CineData')).toBeInTheDocument()
    expect(screen.queryByText('Nenhum resultado')).not.toBeInTheDocument()

    rerender(<ChatbotAnswer resposta={empty} isAdmin={false} isAuthenticated={false} />)
    expect(screen.getByLabelText('Resposta sem resultados')).toBeInTheDocument()
    expect(screen.getByText('Nenhum resultado')).toBeInTheDocument()
    expect(screen.getByText('Não encontrei filmes com esse filtro.')).toBeInTheDocument()
  })
})
