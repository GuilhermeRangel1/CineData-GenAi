import { describe, expect, it, vi } from 'vitest'
import {
  ErroDaApi,
  atualizarFilme,
  listarFilmes,
  obterDetalheMinhaRespostaGenAi,
  obterDetalhePerguntaAnalyticsGenAi,
  obterFilme,
  obterPerguntasAnalyticsGenAi,
  obterResumoAnalyticsGenAi,
  perguntarGenAi,
} from './client'
import { movie } from '../test/movie'
import type { Pagina } from '../types/api'

const catalogo: Pagina<typeof movie> = {
  itens: [movie],
  meta: { pagina: 1, tamanho_pagina: 12, total_itens: 1, total_paginas: 1 },
}

describe('Cache do cliente da API', () => {
  it('reutiliza respostas recentes de catálogo e detalhes', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(catalogo)))
      .mockResolvedValueOnce(new Response(JSON.stringify(movie)))
    vi.stubGlobal('fetch', fetcher)

    const params = new URLSearchParams({ busca: 'cache-catalogo' })
    await listarFilmes(params)
    await listarFilmes(params)
    await obterFilme('cache-detalhe')
    await obterFilme('cache-detalhe')

    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[0][1]).toMatchObject({ cache: 'no-store' })
  })

  it('limpa o cache depois de uma escrita para não exibir dados antigos', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(catalogo)))
      .mockResolvedValueOnce(new Response(JSON.stringify(movie)))
      .mockResolvedValueOnce(new Response(JSON.stringify(catalogo)))
    vi.stubGlobal('fetch', fetcher)

    const params = new URLSearchParams({ busca: 'cache-invalidacao' })
    await listarFilmes(params)
    await atualizarFilme('cache-invalidacao', { titulo: 'Título atualizado' })
    await listarFilmes(params)

    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'PATCH' })
  })
})

describe('Streaming do chatbot', () => {
  it('recompõe eventos divididos entre pacotes e devolve o resultado', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"progress","stage":"searching","message":"Buscando'))
        controller.enqueue(encoder.encode('…"}\n{"type":"result","data":{"answer":"Pronto","rows":[],"insights":[],"metadata":{"columns":[],"row_count":0,"truncated":false,"tool_calls":0}}}\n'))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, {
      headers: { 'Content-Type': 'application/x-ndjson' },
    })))
    const progress = vi.fn()

    const response = await perguntarGenAi('Oi', [], 'conversa-1234', progress)

    expect(response.answer).toBe('Pronto')
    expect(progress).toHaveBeenCalledWith({ stage: 'searching', message: 'Buscando…' })
  })

  it('transforma um evento inválido em erro legível', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{invalid}\n', {
      headers: { 'Content-Type': 'application/x-ndjson' },
    })))

    await expect(perguntarGenAi('Oi')).rejects.toMatchObject({
      codigo: 'stream_error',
      message: 'O chatbot enviou uma resposta inválida. Tente novamente.',
    } satisfies Partial<ErroDaApi>)
  })

  it('usa o proxy autenticado e devolve request ID para uma conta logada', async () => {
    localStorage.setItem('cinedata.session', JSON.stringify({ token: 'session-token', usuario: { id: 'user-1' } }))
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"result","request_id":"request-1","data":{"status":"success","answer":"Pronto","rows":[],"insights":[],"metadata":{"source":"gold","columns":[],"row_count":0,"truncated":false,"tool_calls":1,"cached":false,"request_id":"request-1"}}}\n'))
        controller.close()
      },
    })
    const fetcher = vi.fn().mockResolvedValue(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }))
    vi.stubGlobal('fetch', fetcher)

    const result = await perguntarGenAi('Minha pergunta', [], 'conversa-1234')

    expect(fetcher).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/minha-conta\/genai\/perguntas\/stream$/),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer session-token' }) }),
    )
    expect(result.metadata.request_id).toBe('request-1')
  })

  it('does not treat a stream event ID as owner-bound when response metadata omits it', async () => {
    localStorage.setItem('cinedata.session', JSON.stringify({ token: 'session-token', usuario: { id: 'user-1' } }))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"type":"result","request_id":"unbound-id","data":{"status":"success","answer":"Pronto","rows":[],"insights":[],"metadata":{"source":"gold","columns":[],"row_count":0,"truncated":false,"tool_calls":1,"cached":false}}}\n'))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } })))

    const result = await perguntarGenAi('Minha pergunta')

    expect(result.metadata.request_id).toBeUndefined()
  })

  it('não associa detalhe pessoal à resposta recebida sem sessão', async () => {
    localStorage.clear()
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"type":"result","request_id":"anonymous-id","data":{"status":"success","answer":"Pronto","rows":[],"insights":[],"metadata":{"source":"gold","columns":[],"row_count":0,"truncated":false,"tool_calls":1,"cached":false,"request_id":"anonymous-id"}}}\n'))
        controller.close()
      },
    })
    const fetcher = vi.fn().mockResolvedValue(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }))
    vi.stubGlobal('fetch', fetcher)

    const result = await perguntarGenAi('Pergunta anônima')

    expect(fetcher).toHaveBeenCalledWith(expect.stringMatching(/\/genai\/api\/v1\/questions\/stream$/), expect.any(Object))
    expect(result.metadata.request_id).toBeUndefined()
  })
})

describe('Cliente de observabilidade do GenAI', () => {
  it('usa a API autenticada e serializa filtros e IDs administrativos', async () => {
    localStorage.setItem('cinedata.session', JSON.stringify({ token: 'admin-token', usuario: { id: 'admin-1' } }))
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ periodo_dias: 7, metricas: {}, evolucao: [], modelos: [] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ pagina: 1, tamanho_pagina: 25, total: 0, itens: [] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'req/one' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'req/one' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ pagina: 1, tamanho_pagina: 5, total: 1, itens: [] })))
    vi.stubGlobal('fetch', fetcher)

    await obterResumoAnalyticsGenAi(7)
    await obterPerguntasAnalyticsGenAi({ periodoDias: 30, pagina: 2, rota: '/questions/stream', provedor: 'Google', modelo: 'flash', status: 'timeout', resultado: 'sem_resultados' })
    await obterDetalhePerguntaAnalyticsGenAi('req/one')
    await obterDetalheMinhaRespostaGenAi('req/one')
    await obterPerguntasAnalyticsGenAi({ periodoDias: 7, pagina: 1, tamanhoPagina: 5, request_id: 'lookup-id' })

    const historyUrl = new URL(fetcher.mock.calls[1][0] as string)
    expect(historyUrl.pathname).toBe('/api/v1/admin/analytics/genai/perguntas')
    expect(Object.fromEntries(historyUrl.searchParams)).toMatchObject({
      periodo_dias: '30', pagina: '2', tamanho_pagina: '25', rota: '/questions/stream',
      provedor: 'Google', modelo: 'flash', status: 'timeout',
      resultado: 'sem_resultados',
    })
    expect(fetcher.mock.calls[0][0]).toContain('/admin/analytics/genai/resumo?periodo_dias=7')
    expect(fetcher.mock.calls[2][0]).toContain('/admin/analytics/genai/perguntas/req%2Fone')
    expect(fetcher.mock.calls[3][0]).toContain('/minha-conta/genai/perguntas/req%2Fone/detalhes')
    const lookupUrl = new URL(fetcher.mock.calls[4][0] as string)
    expect(Object.fromEntries(lookupUrl.searchParams)).toEqual({ periodo_dias: '7', pagina: '1', tamanho_pagina: '5', request_id: 'lookup-id' })
    expect(fetcher.mock.calls.every(([, init]) => (init as RequestInit).headers && ((init as RequestInit).headers as Record<string, string>).Authorization === 'Bearer admin-token')).toBe(true)
  })
})
