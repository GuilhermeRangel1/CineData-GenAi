import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ChatbotHub } from './ChatbotHub'

function stubFetchWithCapabilities(fetcher: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/capabilities')) {
      return Promise.resolve(new Response(JSON.stringify({ analytics_available: true })))
    }
    return fetcher(input, init)
  })
}

describe('ChatbotHub GenAI', () => {
  it('preserva o rascunho e a consulta em andamento ao trocar a aparência', async () => {
    let responder!: (response: Response) => void
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { responder = resolve }))
    stubFetchWithCapabilities(fetcher)
    const user = userEvent.setup()
    render(<ChatbotHub />)
    const campo = screen.getByRole('textbox', { name: 'Escreva sua mensagem' })

    await user.type(campo, 'Como funciona o CineData?')
    await user.click(screen.getByRole('button', { name: 'Usar interface Clássica' }))
    expect(campo).toHaveValue('Como funciona o CineData?')
    expect(screen.getByRole('main')).toHaveClass('chatbot-page--classic')
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))
    await user.click(screen.getByRole('button', { name: 'Usar interface Conversa' }))

    await act(async () => responder(new Response(JSON.stringify({
      status: 'success', answer: 'Explore o catálogo de filmes.', rows: [],
      metadata: { source: 'platform', columns: [], row_count: 0, truncated: false, tool_calls: 0 },
    }))))
    expect(screen.getByText('Explore o catálogo de filmes.')).toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('main')).not.toHaveClass('chatbot-page--classic')
  })

  it('permite tentar novamente quando todos os provedores estão indisponíveis', async () => {
    stubFetchWithCapabilities(() => Promise.resolve(new Response(JSON.stringify({
      status: 'error', error: {
        code: 'provider_unavailable',
        message: 'Os provedores de IA estão temporariamente indisponíveis.',
      },
    }), { status: 503 })))
    const user = userEvent.setup()
    render(<ChatbotHub />)
    await user.type(screen.getByLabelText('Escreva sua mensagem'), 'Quais filmes existem?')
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('temporariamente indisponíveis')
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
    expect(screen.queryByText('Consultas aos filmes precisam de um provedor de IA configurado.')).not.toBeInTheDocument()
  })

  it('avisa sobre a chave ausente e bloqueia sugestões de dados, preservando a ajuda da plataforma', async () => {
    const fetcher = vi.fn((input: RequestInfo | URL) => Promise.resolve(new Response(JSON.stringify(
      String(input).endsWith('/capabilities')
        ? { analytics_available: false }
        : {
            status: 'success', answer: 'O chatbot ajuda a explorar o CineData.', rows: [], insights: [],
            metadata: { source: 'platform', columns: [], row_count: 0, truncated: false, tool_calls: 0 },
          },
    ))))
    vi.stubGlobal('fetch', fetcher)
    const user = userEvent.setup()

    render(<ChatbotHub />)
    expect(await screen.findByText('Consultas aos filmes precisam de um provedor de IA configurado.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quais são os 10 filmes com maior receita em BRL?' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Ajuda' }))
    expect(screen.getByRole('button', { name: 'Quantos filmes existem associados a cada gênero?' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'O que o chatbot faz?' })).toBeEnabled()
    expect(fetcher).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'O que o chatbot faz?' }))
    expect(await screen.findByText('O chatbot ajuda a explorar o CineData.')).toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('envia a pergunta ao módulo GenAI e exibe os resultados sem IDs técnicos', async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response(JSON.stringify({
      status: 'success',
      answer: 'Resposta: Os filmes foram ordenados pela receita.',
      rows: [{ sk_movie_id: 1, titulo: 'Filme A', receita_brl: 1250 }],
      metadata: {
        source: 'gold',
        query_id: 'Q01',
        metric: 'receita por filme',
        unit: 'BRL',
        period: 'todo o Gold disponível',
        population: 'filmes com receita_brl não nula',
        limitations: 'sem orçamento',
        columns: ['sk_movie_id', 'titulo', 'receita_brl'],
        row_count: 1,
        truncated: false,
        tool_calls: 1,
      },
    }))))
    stubFetchWithCapabilities(fetcher)
    const user = userEvent.setup()

    render(<ChatbotHub />)
    await user.type(screen.getByLabelText('Escreva sua mensagem'), 'Quais são os 10 filmes com maior receita em BRL?')
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))

    expect(await screen.findByText('Filme A')).toBeInTheDocument()
    expect(screen.getByText('Resposta: Os filmes foram ordenados pela receita.')).toBeInTheDocument()
    expect(screen.getByText('Filmes com maior receita')).toBeInTheDocument()
    expect(screen.getByText(/R\$.*1\.250,00/)).toBeInTheDocument()
    expect(screen.queryByText('sk_movie_id')).not.toBeInTheDocument()
    expect(screen.queryByText('Métrica')).not.toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/questions'),
      expect.objectContaining({
        method: 'POST',
      }),
    )
    const [, options] = (fetcher.mock.calls as unknown as Array<[string, RequestInit]>)[0]!
    expect(JSON.parse(String(options.body))).toMatchObject({
      question: 'Quais são os 10 filmes com maior receita em BRL?', context: [], conversation_id: expect.any(String),
    })
  })

  it('exibe esclarecimento devolvido pela API sem quebrar a conversa', async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response(JSON.stringify({
      status: 'clarification',
      error: { code: 'ambiguous_question', message: 'Informe o período.', details: null },
    }), { status: 422 })))
    stubFetchWithCapabilities(fetcher)
    const user = userEvent.setup()

    render(<ChatbotHub />)
    await user.type(screen.getByLabelText('Escreva sua mensagem'), 'Quais filmes tiveram melhor desempenho?')
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Informe o período.'))
    expect(screen.getByLabelText('Escreva sua mensagem')).toBeEnabled()
  })

  it('mostra falha de conexão de forma clara e permite reenviar a pergunta', async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new TypeError('NetworkError when attempting to fetch resource.'))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: 'success', answer: 'A consulta retornou 1 resultado.',
        rows: [{ titulo: 'Filme A' }],
        metadata: { columns: ['titulo'], row_count: 1, truncated: false, tool_calls: 1 },
      })))
    stubFetchWithCapabilities(fetcher)
    const user = userEvent.setup()
    const question = 'Quais filmes existem?'

    render(<ChatbotHub />)
    await user.type(screen.getByLabelText('Escreva sua mensagem'), question)
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/Não consegui conectar ao chatbot/)
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))

    expect(await screen.findByText('Filme A')).toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(screen.getAllByText(question)).toHaveLength(1)
  })

  it('acompanha digitação, consulta e resposta sem duplicar o envio pelo teclado', async () => {
    let responder!: (response: Response) => void
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { responder = resolve }))
    stubFetchWithCapabilities(fetcher)
    const user = userEvent.setup()
    render(<ChatbotHub />)
    const input = screen.getByLabelText('Escreva sua mensagem')

    await user.type(input, 'Filmes')
    await user.keyboard('{Shift>}{Enter}{/Shift}por gênero')
    expect(input).toHaveValue('Filmes\npor gênero')
    expect(fetcher).not.toHaveBeenCalled()
    await user.keyboard('{Enter}{Enter}')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(input).toBeDisabled()
    expect(screen.getByText('Entendendo sua pergunta…')).toBeInTheDocument()
    expect(screen.getByLabelText('Chatbot está respondendo')).toBeInTheDocument()

    await act(async () => responder(new Response(JSON.stringify({
      status: 'success', answer: 'Nenhum resultado.', rows: [],
      metadata: { columns: [], row_count: 0, truncated: false, tool_calls: 1 },
    }))))
    expect(screen.queryByLabelText('Chatbot está respondendo')).not.toBeInTheDocument()
    expect(screen.getByText('Nenhum resultado.')).toBeInTheDocument()
    expect(input).toBeEnabled()
    expect(input).toHaveFocus()
  })

  it('envia somente o resumo semântico das respostas anteriores e permite iniciar outra conversa', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: 'success', answer: 'Dados encontrados.', rows: [], insights: [],
        metadata: { metric: 'nota IMDb média por ano', unit: 'pontos IMDb', period: 'todo o Gold disponível', population: 'filmes válidos', columns: [], row_count: 0, truncated: false, tool_calls: 1 },
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: 'success', answer: 'Dados de 2020.', rows: [], insights: [],
        metadata: { columns: [], row_count: 0, truncated: false, tool_calls: 1 },
      })))
    stubFetchWithCapabilities(fetcher)
    const user = userEvent.setup()
    render(<ChatbotHub />)

    const input = screen.getByLabelText('Escreva sua mensagem')
    await user.type(input, 'Qual é a nota IMDb média por ano?')
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))
    await screen.findByText('Dados encontrados.')
    await user.type(input, 'E em 2020?')
    await user.click(screen.getByRole('button', { name: 'Enviar mensagem' }))

    const [, continuationOptions] = (fetcher.mock.calls as unknown as Array<[string, RequestInit]>).at(-1)!
    expect(JSON.parse(String(continuationOptions.body))).toMatchObject({
      question: 'E em 2020?',
      context: [{ question: 'Qual é a nota IMDb média por ano?', metric: 'nota IMDb média por ano', unit: 'pontos IMDb', period: 'todo o Gold disponível', population: 'filmes válidos' }],
      conversation_id: expect.any(String),
    })
    await user.click(screen.getByRole('button', { name: 'Nova conversa' }))
    await user.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(screen.getByRole('heading', { name: 'O que você quer descobrir sobre filmes?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nova conversa' })).toBeInTheDocument()
  })
})
