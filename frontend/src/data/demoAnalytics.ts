import type { obterPerguntasAnalyticsGenAi } from '../api/client'
import type {
  DetalhePerguntaAnalyticsGenAi as Detail,
  PaginaPerguntasAnalyticsGenAi as History,
  PerguntaAnalyticsGenAi as Question,
  ResumoAnalyticsGenAi as Summary,
} from '../types/api'

const model = 'gemini-3.5-flash-lite'
const route = '/questions/stream'
const today = Date.now()
const dayMs = 24 * 60 * 60 * 1000
const samples = [
  { days: 0, duration: 1320, outcome: 'concluida_sem_falhas', evaluation: 'concordante' },
  { days: 1, duration: 5280, outcome: 'concluida_com_falhas', evaluation: 'divergente' },
  { days: 4, duration: 12, outcome: 'concluida_sem_falhas', evaluation: 'sem_avaliacao', cache: true },
  { days: 12, duration: 4000, outcome: 'timeout', evaluation: 'sem_avaliacao' },
  { days: 18, duration: 950, outcome: 'concluida_sem_falhas', evaluation: 'concordante' },
  { days: 24, duration: 15, outcome: 'concluida_sem_falhas', evaluation: 'sem_avaliacao', cache: true },
  { days: 33, duration: 1800, outcome: 'concluida_sem_falhas', evaluation: 'concordante' },
] as const

const records = samples.map((sample, index) => {
  const start = new Date(today - sample.days * dayMs)
  const cache = 'cache' in sample
  const timeout = sample.outcome === 'timeout'
  const recovered = sample.outcome === 'concluida_com_falhas'
  const success = !timeout && !cache ? 1 : 0
  const failure = timeout || recovered ? 1 : 0
  const calls = success + failure
  const cost = success ? 0.0012 : null
  const id = `d0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
  const status = timeout ? 'timeout' : 'sucesso'
  const item: Question = {
    request_id: id, iniciada_em: start.toISOString(), rota: route, status,
    duracao_ms: sample.duration, cache_hit: cache, chamadas_modelo: calls, falhas_modelo: failure,
    status_chamadas: { sucesso: success, timeout: failure },
    modelos: calls ? [model] : [], resultado: timeout ? 'nao_registrado' : 'com_dados',
    causa: failure ? 'provider_timeout' : null, etapa_falha: failure ? 'provedor' : null,
    provedor_falho: failure ? 'gemini' : null, custo_estimado: cost, referencia_paga: cost,
    chamadas_com_referencia: success, moeda: 'USD', tentativas_com_custo: success,
    tentativas_total: calls, tokens_entrada: success ? 800 : null, tokens_saida: success ? 100 : null,
  }
  const attempt = (failed: boolean): Detail['tentativas'][number] => ({
    provedor: 'gemini', modelo: model, status: failed ? 'timeout' : 'sucesso',
    duracao_ms: failed ? 4000 : sample.duration - (recovered ? 4000 : 0),
    tokens_entrada: failed ? null : 800, tokens_saida: failed ? null : 100,
    custo_estimado: failed ? null : cost, moeda: 'USD', codigo_erro: failed ? 'timeout' : null,
    fallback: !failed && recovered, numero_tentativa: !failed && recovered ? 2 : 1,
  })
  const sql = timeout ? null : 'SELECT titulo FROM dim_movies WHERE ano_lancamento = ? LIMIT 10'
  const detail: Detail = {
    request_id: id, iniciada_em: item.iniciada_em,
    finalizada_em: new Date(start.getTime() + sample.duration).toISOString(),
    rota: route, status, duracao_total_ms: sample.duration, cache_hit: cache, origem: timeout ? null : 'gold',
    filtros: timeout ? {} : { ano: 2024 }, concordancia_referencia: sample.evaluation,
    causa: item.causa, etapa_falha: item.etapa_falha, provedor_falho: item.provedor_falho,
    resultado: item.resultado, recebeu_resposta: !timeout, recuperada: recovered,
    etapas: timeout ? [] : [{ nome: 'execucao_gold', duracao_ms: cache ? 0 : 85, status: 'sucesso' }],
    tentativas: [...(failure ? [attempt(true)] : []), ...(success ? [attempt(false)] : [])],
    sql_gerado: sql, sql_executado: sql, linhas_retornadas: timeout ? null : 10,
  }
  return { item, detail, sample, success, failure }
})

function latency(values: number[]) {
  const sorted = values.toSorted((left, right) => left - right)
  return {
    p50_ms: sorted[Math.ceil(sorted.length * 0.5) - 1] ?? null,
    p95_ms: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null,
    base: sorted.length,
  }
}

type HistoryParams = Parameters<typeof obterPerguntasAnalyticsGenAi>[0]

export const demoAnalytics = {
  async summary(periodo: Summary['periodo_dias'], signal: AbortSignal): Promise<Summary> {
    signal.throwIfAborted()
    const data = records.filter(({ sample }) => sample.days < periodo)
    const total = data.length
    const metric = (quantidade: number) => ({ quantidade, taxa: quantidade / total, base: total })
    const count = (outcome: string) => data.filter(({ sample }) => sample.outcome === outcome).length
    const clean = count('concluida_sem_falhas')
    const recovered = count('concluida_com_falhas')
    const timeouts = count('timeout')
    const cache = data.filter(({ item }) => item.cache_hit).length
    const modeled = data.flatMap(({ detail }) => detail.tentativas)
    const successes = modeled.filter(({ status }) => status === 'sucesso').length
    const cost = successes * 0.0012
    const modelTiming = { provedor: 'gemini', modelo: model, chamadas: modeled.length, ...latency(modeled.map(({ duracao_ms }) => duracao_ms)) }
    const matches = data.filter(({ sample }) => sample.evaluation === 'concordante').length
    const divergences = data.filter(({ sample }) => sample.evaluation === 'divergente').length
    return {
      periodo_dias: periodo,
      metricas: {
        perguntas: total, chamadas_modelo: modeled.length,
        latencia: latency(data.filter(({ detail }) => detail.recebeu_resposta).map(({ sample }) => sample.duration)),
        erros: metric(timeouts), sucessos: metric(clean + recovered), sem_falhas: metric(clean),
        desfechos: {
          concluidas_sem_falhas: metric(clean), concluidas_com_falhas: metric(recovered),
          sem_resposta: metric(timeouts), canceladas: metric(0),
        },
        concordancia_referencia: {
          concordantes: matches, divergentes: divergences, sem_avaliacao: total - matches - divergences,
          recuperadas: recovered, base: matches + divergences,
        },
        cache: { acertos: cache, taxa: cache / total, base: total },
        latencia_por_modelo: [modelTiming],
        custo_estimado: { valor: cost, moeda: 'USD', tentativas_total: modeled.length, tentativas_com_custo: successes },
      },
      evolucao: Array.from({ length: periodo }, (_, index) => {
        const days = periodo - 1 - index
        const record = data.find(({ sample }) => sample.days === days)
        const outcome = record?.sample.outcome
        return {
          data: new Date(today - days * dayMs).toISOString().slice(0, 10),
          perguntas: Number(Boolean(record)),
          latencia_p95_ms: outcome === 'timeout' ? null : record?.sample.duration ?? null,
          custo_estimado: record?.item.custo_estimado ?? null,
          referencia_paga: record?.item.referencia_paga ?? null,
          chamadas_com_referencia: record?.success ?? 0,
          moeda: 'USD', chamadas_modelo: record?.item.chamadas_modelo ?? 0,
          status_chamadas: record?.item.status_chamadas,
          concluidas_sem_falhas: Number(outcome === 'concluida_sem_falhas'),
          concluidas_com_falhas: Number(outcome === 'concluida_com_falhas'),
          sem_resposta: Number(outcome === 'timeout'), canceladas: 0,
        }
      }),
      modelos: [{
        ...modelTiming, falhas_modelo: modeled.length - successes,
        custo_estimado: cost, referencia_paga: cost, chamadas_com_referencia: successes,
        tokens_entrada: successes * 800, tokens_saida: successes * 100,
        tentativas_com_custo: successes, tentativas_total: modeled.length, moeda: 'USD',
      }],
    }
  },

  async history(params: HistoryParams, signal: AbortSignal): Promise<History> {
    signal.throwIfAborted()
    const items = records.filter(({ item, sample, failure, success }) => {
      if (params.request_id) return item.request_id === params.request_id
      return sample.days < params.periodoDias
        && (!params.status || params.status === sample.outcome || (params.status === 'sem_resposta' && sample.outcome === 'timeout'))
        && (!params.cache || (params.cache === 'sim') === item.cache_hit)
        && (!params.provedor || (params.provedor === 'gemini' && item.chamadas_modelo > 0))
        && (!params.modelo || item.modelos?.includes(params.modelo))
        && (!params.status_chamada || (params.status_chamada === 'sucesso' ? success > 0 : ['timeout', 'falha'].includes(params.status_chamada) && failure > 0))
        && (!params.resultado || params.resultado === item.resultado)
        && (!params.avaliacao || (params.avaliacao === 'avaliada' ? sample.evaluation !== 'sem_avaliacao' : params.avaliacao === sample.evaluation))
    }).map(({ item }) => item)
    const size = params.tamanhoPagina ?? 5
    const start = (params.pagina - 1) * size
    return { itens: items.slice(start, start + size), total: items.length, pagina: params.pagina, tamanho_pagina: size }
  },

  async detail(id: string, signal: AbortSignal): Promise<Detail> {
    signal.throwIfAborted()
    const record = records.find(({ item }) => item.request_id === id)
    if (!record) throw new Error('Exemplo não encontrado.')
    return record.detail
  },
}
