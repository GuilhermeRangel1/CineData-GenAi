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
    desfechos: {
      concluidas_sem_falhas: { quantidade: 1, taxa: 0.5, base: 2 },
      concluidas_com_falhas: { quantidade: 1, taxa: 0.5, base: 2 },
      sem_resposta: { quantidade: 0, taxa: 0, base: 2 },
      canceladas: { quantidade: 0, taxa: 0, base: 2 },
    },
    pendentes_atrasadas: { quantidade: 1, limite_segundos: 30 },
    latencia_usuario: { primeiro_progresso: { p50_ms: 400, p95_ms: 900, base: 2 }, resposta_final: { p50_ms: 1200, p95_ms: 4200, base: 2 } },
    latencia_cache: {
      cache: { chamadas: 1, p50_ms: 2, p95_ms: 4, base: 1 },
      processamento: { chamadas: 1, p50_ms: 1200, p95_ms: 4200, base: 1 },
    },
    latencia_por_modelo: [{ provedor: 'Google', modelo: 'gemini-2.5-flash', chamadas: 3, p50_ms: 1600, p95_ms: 3900, base: 2 }],
    concordancia_referencia: { concordantes: 1, divergentes: 1, sem_avaliacao: 0, recuperadas: 1, base: 2 },
    cache: { acertos: 1, taxa: 0.5, base: 2 },
    custo_estimado: { valor: 0.03, moeda: 'USD', tentativas_com_custo: 2, tentativas_total: 3 },
  },
  evolucao: [
    { data: '2026-11-27', perguntas: 1, latencia_p95_ms: 1200, custo_estimado: 0.01, moeda: 'USD', total_periodo: 1, concluidas_sem_falhas: 0, concluidas_com_falhas: 1, sem_resposta: 0, canceladas: 0 },
    { data: '2026-11-28', perguntas: 1, latencia_p95_ms: 4200, custo_estimado: null, moeda: 'USD', total_periodo: 1, concluidas_sem_falhas: 1, concluidas_com_falhas: 0, sem_resposta: 0, canceladas: 0 },
  ],
  modelos: [{ provedor: 'Google', modelo: 'gemini-2.5-flash', chamadas: 3, falhas_modelo: 1, p50_ms: 1600, p95_ms: 3900, base: 2, tokens_entrada: 800, tokens_saida: 120, custo_estimado: 0.03, referencia_paga: 0.03, chamadas_com_referencia: 2, tentativas_com_custo: 2, tentativas_total: 3, moeda: 'USD' }],
  comparacao_periodo_anterior: {
    periodo_dias: 30,
    anterior: { inicio: '2026-10-29', fim: '2026-11-27' },
    metricas: {
      perguntas: { atual: 2, anterior: 1, variacao_absoluta: 1, variacao_percentual: 100 },
      sem_resposta: { atual: 0, anterior: 1, variacao_absoluta: -1, variacao_percentual: -100 },
      falhas: { atual: 1, anterior: 2, variacao_absoluta: -1, variacao_percentual: -50 },
      custo_estimado: { atual: 0.03, anterior: 0.02, variacao_absoluta: 0.01, variacao_percentual: 50 },
    },
  },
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
    falhas_modelo: 1,
    status_chamadas: { sucesso: 1, timeout: 1 },
    modelos: ['gemini-2.5-flash', 'llama-3.3-70b'],
    resultado: 'com_dados',
    causa: 'provider_unavailable',
    etapa_falha: 'provedor',
    provedor_falho: 'Google',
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
  concordancia_referencia: 'divergente',
  primeiro_progresso_ms: 400,
  resposta_final_ms: 4830,
  causa: 'provider_unavailable',
  etapa_falha: 'provedor',
  provedor_falho: 'Google',
  recebeu_resposta: true,
  resultado: 'com_dados',
  recuperada: true,
  etapas: [{ nome: 'gold_execution', duracao_ms: 486, status: 'sucesso' }],
  tentativas: [
    { provedor: 'Google', modelo: 'gemini-2.5-flash', duracao_ms: 3020, status: 'timeout', tokens_entrada: null, tokens_saida: null, custo_estimado: null, moeda: 'USD', codigo_erro: 'timeout', fallback: false, numero_tentativa: 1, recuperada: true },
    { provedor: 'Groq', modelo: 'llama-3.3-70b', duracao_ms: 3910, status: 'sucesso', tokens_entrada: 80, tokens_saida: 22, custo_estimado: 0.003, moeda: 'USD', codigo_erro: null, fallback: true, numero_tentativa: 2, recuperada: false },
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
  expect(screen.getByRole('button', { name: /Concluídas sem falhas/ })).toBeInTheDocument()
  expect((await screen.findAllByText('gemini-2.5-flash')).length).toBeGreaterThan(0)
  expect(screen.getAllByText('2 de 3 chamadas com estimativa').length).toBeGreaterThan(0)
  expect(screen.getByText('Valores diários para leitura')).toBeInTheDocument()
  expect(screen.getAllByText('request-fallback').length).toBeGreaterThan(0)
  expect(screen.getByText('Concordância com a referência')).toBeInTheDocument()
  expect(screen.getAllByText('Estimativa indisponível').length).toBeGreaterThan(0)
  expect(obterResumoAnalyticsGenAi).toHaveBeenCalledWith(30, expect.any(AbortSignal))
  expect(obterPerguntasAnalyticsGenAi).toHaveBeenCalledWith(expect.objectContaining({ periodoDias: 30, pagina: 1, tamanhoPagina: 5 }), expect.any(AbortSignal))
})

it('shows terminal outcomes, perceived latency and daily outcome breakdown', async () => {
  render(<GenAiAnalyticsDashboard periodo={30} />)

  expect(await screen.findByRole('heading', { name: 'O que aconteceu no período' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Concluídas com falhas/ })).toHaveTextContent('1 de 2 perguntas')
  expect(screen.getByText(/em andamento há mais de 30s/)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Comparação com o período anterior' })).not.toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: 'Mediana' })).toBeVisible()
  expect(screen.queryByText('Até a emissão do primeiro progresso')).not.toBeInTheDocument()
  expect(screen.queryByText('Atendidas pelo cache')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Desfechos' }))
  expect(screen.getByRole('group', { name: 'Perguntas por desfecho, agrupadas por dia' })).toBeInTheDocument()
  await userEvent.click(screen.getByText('Valores diários para leitura'))
  expect(screen.getByRole('region', { name: 'Tabela de valores diários' })).toHaveTextContent('Sem falhasCom falhasSem respostaCanceladas')
})

it('filters the history by reference evaluation', async () => {
  render(<GenAiAnalyticsDashboard periodo={30} />)
  const filter = await screen.findByLabelText('Avaliação de referência')
  await userEvent.selectOptions(filter, 'divergente')
  expect(screen.getByLabelText('Avaliação de referência')).toHaveValue('divergente')
  await waitFor(() => expect(vi.mocked(obterPerguntasAnalyticsGenAi)).toHaveBeenLastCalledWith(
    expect.objectContaining({ avaliacao: 'divergente', pagina: 1 }), expect.any(AbortSignal),
  ))
})

it('links an outcome and a model failure count to the matching history filters', async () => {
  const user = userEvent.setup()
  render(<GenAiAnalyticsDashboard periodo={30} />)
  await screen.findByRole('button', { name: /Sem resposta por erro ou timeout/ })

  await user.click(screen.getByRole('button', { name: /Sem resposta por erro ou timeout/ }))
  await waitFor(() => expect(obterPerguntasAnalyticsGenAi).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: 'sem_resposta', periodoDias: 30 }), expect.any(AbortSignal),
  ))
  expect(screen.getByLabelText('Status da pergunta')).toHaveValue('sem_resposta')

  await user.selectOptions(screen.getByLabelText('Avaliação de referência'), 'avaliada')
  await user.selectOptions(screen.getByLabelText('Desfecho'), 'sem_resultados')
  await user.click(screen.getByRole('button', { name: /1 chamada com falha/ }))
  await waitFor(() => expect(obterPerguntasAnalyticsGenAi).toHaveBeenLastCalledWith(
    expect.objectContaining({ periodoDias: 30, pagina: 1, avaliacao: '', resultado: '', status: '', status_chamada: 'falha', provedor: 'Google', modelo: 'gemini-2.5-flash', cache: '' }),
    expect.any(AbortSignal),
  ))
  await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  await waitFor(() => expect(obterPerguntasAnalyticsGenAi).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: '', status_chamada: '', cache: '', provedor: '', modelo: '', resultado: '' }),
    expect.any(AbortSignal),
  ))
})

it('searches by request ID across period and dropdown filters and can return to the filtered list', async () => {
  const user = userEvent.setup()
  vi.mocked(obterPerguntasAnalyticsGenAi).mockResolvedValue({ pagina: 1, tamanho_pagina: 5, total: 0, itens: [] })
  render(<GenAiAnalyticsDashboard periodo={7} />)

  await user.selectOptions(screen.getByLabelText('Desfecho'), 'sem_resultados')
  await user.selectOptions(screen.getByLabelText('Status da pergunta'), 'timeout')
  const outsidePeriodId = '00000000-0000-4000-8000-000000000001'
  await user.type(screen.getByLabelText('Buscar pelo ID da resposta'), outsidePeriodId)
  await user.click(screen.getByRole('button', { name: 'Buscar' }))

  await waitFor(() => expect(obterPerguntasAnalyticsGenAi).toHaveBeenLastCalledWith(
    { periodoDias: 7, pagina: 1, tamanhoPagina: 5, request_id: outsidePeriodId }, expect.any(AbortSignal),
  ))
  expect(await screen.findByText('Nenhum registro encontrado para este ID. Ele pode ter expirado ou não existir.')).toBeInTheDocument()
  expect(screen.getByText(/período e filtros abaixo estão ignorados/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Limpar busca' }))
  await waitFor(() => expect(obterPerguntasAnalyticsGenAi).toHaveBeenLastCalledWith(
    expect.objectContaining({ periodoDias: 7, resultado: 'sem_resultados', status: 'timeout' }), expect.any(AbortSignal),
  ))
})

it('shows delayed in-progress lookups as pending and never as confirmed timeouts', async () => {
  vi.mocked(obterPerguntasAnalyticsGenAi).mockResolvedValue({
    pagina: 1, tamanho_pagina: 5, total: 1, itens: [{
      ...history.itens[0], status: 'em_andamento', em_andamento: true, pendente_atrasada: true,
      causa: null, resultado: 'nao_registrado',
    }],
  })
  render(<GenAiAnalyticsDashboard periodo={30} />)
  expect(await screen.findAllByText('Pendente há mais de 30 s')).not.toHaveLength(0)
  expect(screen.queryByText('Tempo esgotado', { selector: '.genai-status' })).not.toBeInTheDocument()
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
  expect(screen.getByRole('heading', { name: 'Diagnóstico e desfecho' })).toBeInTheDocument()
  expect(screen.getAllByText('Provedor indisponível').length).toBeGreaterThan(0)
  expect(screen.getByText('Os dados divergiram da consulta de referência.')).toBeInTheDocument()
  expect(screen.getAllByText('Até a resposta final').length).toBeGreaterThan(0)
  expect(screen.getByText('A próxima tentativa recuperou a resposta')).toBeInTheDocument()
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
  expect(screen.getAllByText('2 de 3 chamadas com estimativa')[0]).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Estimativa no plano pago' }))
  const point = screen.getByLabelText(/0,002/)
  await userEvent.hover(point)
  expect(screen.getByText(/0,002/, { selector: '.genai-chart-tooltip p' })).toBeVisible()
  await userEvent.unhover(point)
  await userEvent.click(screen.getByText('Valores diários para leitura'))
  expect(screen.getByText(/0,001/)).toBeVisible()
  expect(screen.getByText(/0,002/)).toBeVisible()
})
