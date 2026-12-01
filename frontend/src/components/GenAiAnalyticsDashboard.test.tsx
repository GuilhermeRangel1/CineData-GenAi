import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  obterDetalhePerguntaAnalyticsGenAi,
  obterPerguntasAnalyticsGenAi,
  obterResumoAnalyticsGenAi,
} from '../api/client'
import type {
  DetalhePerguntaAnalyticsGenAi,
  PaginaPerguntasAnalyticsGenAi,
  ResumoAnalyticsGenAi,
} from '../types/api'
import { GenAiAnalyticsDashboard } from './GenAiAnalyticsDashboard'

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client')
  return {
    ...actual,
    obterResumoAnalyticsGenAi: vi.fn(),
    obterPerguntasAnalyticsGenAi: vi.fn(),
    obterDetalhePerguntaAnalyticsGenAi: vi.fn(),
  }
})

const summary: ResumoAnalyticsGenAi = {
  periodo_dias: 30,
  metricas: {
    perguntas: 2,
    chamadas_modelo: 3,
    latencia: { p50_ms: 1200, p95_ms: 4200, base: 2 },
    erros: { quantidade: 0, taxa: 0, base: 2 },
    sucessos: { quantidade: 2, taxa: 1, base: 2 },
    cache: { acertos: 1, taxa: 0.5, base: 2 },
    custo_estimado: { valor: 0.03, moeda: 'USD', tentativas_com_custo: 2, tentativas_total: 3 },
  },
  evolucao: [
    { data: '2026-11-27', perguntas: 1, latencia_p95_ms: 1200, custo_estimado: 0.01, moeda: 'USD' },
    { data: '2026-11-28', perguntas: 1, latencia_p95_ms: 4200, custo_estimado: null, moeda: 'USD' },
  ],
  modelos: [{ provedor: 'Google', modelo: 'gemini-2.5-flash', chamadas: 3, tokens_entrada: 800, tokens_saida: 120, custo_estimado: 0.03, referencia_paga: 0.03, chamadas_com_referencia: 2, tentativas_com_custo: 2, tentativas_total: 3, moeda: 'USD' }],
}

const history: PaginaPerguntasAnalyticsGenAi = {
  pagina: 1,
  tamanho_pagina: 5,
  total: 1,
  itens: [{
    request_id: 'request-fallback',
    iniciada_em: '2026-11-28T14:18:00Z',
    rota: '/questions/stream',
    status: 'sucesso',
    duracao_ms: 4830,
    cache_hit: false,
    chamadas_modelo: 2,
    custo_estimado: null,
    moeda: 'USD',
    tentativas_com_custo: 1,
    tentativas_total: 2,
  }],
}

const detail: DetalhePerguntaAnalyticsGenAi = {
  request_id: 'request-fallback',
  iniciada_em: '2026-11-28T14:18:00Z',
  finalizada_em: '2026-11-28T14:18:05Z',
  rota: '/questions/stream',
  status: 'sucesso',
  duracao_total_ms: 4830,
  cache_hit: false,
  origem: 'gold',
  filtros: { ano: 2024 },
  etapas: [{ nome: 'gold_execution', duracao_ms: 486, status: 'sucesso' }],
  tentativas: [
    { provedor: 'Google', modelo: 'gemini-2.5-flash', duracao_ms: 3020, status: 'timeout', tokens_entrada: null, tokens_saida: null, custo_estimado: null, moeda: 'USD', codigo_erro: 'timeout', fallback: false },
    { provedor: 'Groq', modelo: 'llama-3.3-70b', duracao_ms: 3910, status: 'sucesso', tokens_entrada: 80, tokens_saida: 22, custo_estimado: 0.003, moeda: 'USD', codigo_erro: null, fallback: true },
  ],
  sql_gerado: 'SELECT genre FROM films WHERE title = ?;',
  sql_executado: 'SELECT genre FROM gold_films WHERE title = ?;',
  linhas_retornadas: 5,
}

beforeEach(() => {
  vi.mocked(obterResumoAnalyticsGenAi).mockResolvedValue(summary)
  vi.mocked(obterPerguntasAnalyticsGenAi).mockResolvedValue(history)
  vi.mocked(obterDetalhePerguntaAnalyticsGenAi).mockResolvedValue(detail)
})

it('shows metrics, estimate coverage, daily values, model usage and paginated history', async () => {
  render(<GenAiAnalyticsDashboard periodo={30} />)

  expect(await screen.findByText('3 chamadas ao modelo')).toBeInTheDocument()
  expect(screen.getByText('2 de 2 sem falhas')).toBeInTheDocument()
  expect((await screen.findAllByText('gemini-2.5-flash')).length).toBeGreaterThan(0)
  expect(screen.getAllByText('2 de 3 chamadas com estimativa').length).toBeGreaterThan(0)
  expect(screen.getByText('Valores diários para leitura')).toBeInTheDocument()
  expect(screen.getAllByText('request-fallback').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Estimativa indisponível').length).toBeGreaterThan(0)
  expect(obterResumoAnalyticsGenAi).toHaveBeenCalledWith(30, expect.any(AbortSignal))
  expect(obterPerguntasAnalyticsGenAi).toHaveBeenCalledWith(expect.objectContaining({ periodoDias: 30, pagina: 1, tamanhoPagina: 5 }), expect.any(AbortSignal))
})

it('loads five questions first and appends the next page', async () => {
  const items = Array.from({ length: 6 }, (_, index) => ({
    ...history.itens[0], request_id: `question-${index + 1}`,
  }))
  vi.mocked(obterPerguntasAnalyticsGenAi).mockImplementation(async ({ pagina }) => ({
    ...history, pagina, total: items.length, itens: items.slice((pagina - 1) * 5, pagina * 5),
  }))
  render(<GenAiAnalyticsDashboard periodo={30} />)
  expect(await screen.findByText('Mostrando 5 de 6')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ver mais consultas' }))
  expect(await screen.findByText('Mostrando 6 de 6')).toBeInTheDocument()
  expect(screen.getAllByText('question-1').length).toBeGreaterThan(0)
  expect(screen.getAllByText('question-6').length).toBeGreaterThan(0)
  expect(screen.queryByRole('button', { name: 'Ver mais consultas' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ver menos consultas' }))
  expect(await screen.findByText('Mostrando 5 de 6')).toBeInTheDocument()
  expect(screen.queryByText('question-6')).not.toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Ver mais consultas' })).toBeEnabled()
})

it('resets to page one when a filter changes and opens an owner-independent admin detail', async () => {
  vi.mocked(obterPerguntasAnalyticsGenAi).mockResolvedValue({ ...history, pagina: 2, total: 30 })
  const user = userEvent.setup()
  render(<GenAiAnalyticsDashboard periodo={30} />)

  await screen.findAllByText('request-fallback')
  await user.selectOptions(screen.getByLabelText('Status da pergunta'), 'timeout')
  await waitFor(() => expect(obterPerguntasAnalyticsGenAi).toHaveBeenLastCalledWith(
    expect.objectContaining({ pagina: 1, status: 'timeout', periodoDias: 30 }),
    expect.any(AbortSignal),
  ))
  await user.click(screen.getAllByRole('button', { name: 'Ver detalhes' })[0])

  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(await screen.findByText('Fallback vinculado a esta pergunta')).toBeInTheDocument()
  expect(screen.getByText(/0,003/)).toBeInTheDocument()
  expect(screen.getByText('SQL gerado')).toBeInTheDocument()
  expect(screen.getByText('SQL executado')).toBeInTheDocument()
  expect(screen.getByText('5 linhas retornadas')).toBeInTheDocument()
  expect(screen.getAllByText('Valores literais podem estar ocultados por privacidade.')).toHaveLength(2)
  expect(obterDetalhePerguntaAnalyticsGenAi).toHaveBeenCalledWith('request-fallback', expect.any(AbortSignal))
})

it('shows the daily paid equivalent when the cost card uses the free-tier comparison', async () => {
  vi.mocked(obterResumoAnalyticsGenAi).mockResolvedValue({
    ...summary,
    metricas: { ...summary.metricas, custo_estimado: { valor: 0, moeda: 'USD', tentativas_com_custo: 3, tentativas_total: 3 } },
    modelos: [{ ...summary.modelos[0], provedor: 'gemini', modelo: 'gemini-3.5-flash-lite' }],
    evolucao: summary.evolucao.map((day, index) => ({ ...day, referencia_paga: index ? 0.002 : 0.001, chamadas_com_referencia: index ? 2 : 1 })),
  })
  render(<GenAiAnalyticsDashboard periodo={30} />)
  expect(await screen.findByText('Estimativa no plano pago')).toBeInTheDocument()
  expect(screen.getByText('Na cota gratuita: US$ 0,00')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Estimativa no plano pago' }))
  const point = screen.getByLabelText(/0,002/)
  await userEvent.hover(point)
  expect(screen.getByText(/0,002/, { selector: '.genai-chart-tooltip strong' })).toBeVisible()
  await userEvent.unhover(point)
  await userEvent.click(screen.getByText('Valores diários para leitura'))
  expect(screen.getByText(/0,001/)).toBeVisible()
  expect(screen.getByText(/0,002/)).toBeVisible()
})
