"""HTTP contracts for the GenAI analytics and per-response details."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class GenAiStrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LatencyGenAi(GenAiStrictModel):
    p50_ms: int | None = Field(default=None, ge=0)
    p95_ms: int | None = Field(default=None, ge=0)
    base: int = Field(ge=0)


class RateGenAi(GenAiStrictModel):
    quantidade: int = Field(ge=0)
    taxa: float | None = Field(default=None, ge=0, le=1)
    base: int = Field(ge=0)


class CacheGenAi(GenAiStrictModel):
    acertos: int = Field(ge=0)
    taxa: float | None = Field(default=None, ge=0, le=1)
    base: int = Field(ge=0)


class CoverageGenAi(GenAiStrictModel):
    valor: float | None = Field(default=None, ge=0)
    moeda: Literal["USD"] | None = None
    tentativas_com_custo: int = Field(ge=0)
    tentativas_total: int = Field(ge=0)


class MetricasGenAi(GenAiStrictModel):
    perguntas: int = Field(ge=0)
    chamadas_modelo: int = Field(ge=0)
    latencia: LatencyGenAi
    erros: RateGenAi
    sucessos: RateGenAi
    sem_falhas: RateGenAi | None = None
    precisao: RateGenAi | None = None
    falhas: RateGenAi | None = None
    desfechos: dict[str, RateGenAi] = Field(default_factory=dict)
    pendentes_atrasadas: dict[str, int] = Field(default_factory=dict)
    latencia_usuario: dict[str, LatencyGenAi] = Field(default_factory=dict)
    latencia_cache: dict[str, dict[str, int | None]] = Field(default_factory=dict)
    latencia_por_modelo: list[dict[str, Any]] = Field(default_factory=list)
    concordancia_referencia: dict[str, int] = Field(default_factory=dict)
    cache: CacheGenAi
    custo_estimado: CoverageGenAi


class EvolucaoGenAi(GenAiStrictModel):
    data: str
    perguntas: int = Field(ge=0)
    latencia_p95_ms: int | None = Field(default=None, ge=0)
    custo_estimado: float | None = Field(default=None, ge=0)
    referencia_paga: float | None = Field(default=None, ge=0)
    chamadas_com_referencia: int = Field(default=0, ge=0)
    respostas_com_tempo: int = Field(default=0, ge=0)
    chamadas_modelo: int | None = Field(default=None, ge=0)
    status_chamadas: dict[Literal["sucesso", "erro", "timeout"], int] | None = None
    total_periodo: int = Field(default=0, ge=0)
    concluidas_sem_falhas: int = Field(default=0, ge=0)
    concluidas_com_falhas: int = Field(default=0, ge=0)
    sem_resposta: int = Field(default=0, ge=0)
    canceladas: int = Field(default=0, ge=0)
    moeda: Literal["USD"] | None = None


class MetricaComparadaGenAi(GenAiStrictModel):
    atual: float | int | None
    anterior: float | int | None
    variacao_absoluta: float | int | None
    variacao_percentual: float | None


class ComparacaoPeriodoGenAi(GenAiStrictModel):
    periodo_dias: int = Field(ge=7, le=90)
    anterior: dict[str, str]
    metricas: dict[str, MetricaComparadaGenAi]


class LatenciaModeloGenAi(GenAiStrictModel):
    provedor: str
    modelo: str
    chamadas: int = Field(ge=0)
    p50_ms: int | None = Field(default=None, ge=0)
    p95_ms: int | None = Field(default=None, ge=0)
    base: int = Field(ge=0)


class ModeloGenAi(GenAiStrictModel):
    provedor: str
    modelo: str
    chamadas: int = Field(ge=0)
    falhas_modelo: int = Field(default=0, ge=0)
    p50_ms: int | None = Field(default=None, ge=0)
    p95_ms: int | None = Field(default=None, ge=0)
    base: int = Field(default=0, ge=0)
    referencia_paga: float | None = Field(default=None, ge=0)
    chamadas_com_referencia: int = Field(default=0, ge=0)
    tokens_entrada: int | None = Field(default=None, ge=0)
    tokens_saida: int | None = Field(default=None, ge=0)
    tentativas_com_tokens_entrada: int | None = Field(default=None, ge=0)
    tentativas_com_tokens_saida: int | None = Field(default=None, ge=0)
    custo_estimado: float | None = Field(default=None, ge=0)
    tentativas_com_custo: int = Field(ge=0)
    tentativas_total: int = Field(ge=0)
    moeda: Literal["USD"] | None = None


class ResumoGenAi(GenAiStrictModel):
    periodo_dias: int = Field(ge=7, le=90)
    metricas: MetricasGenAi
    evolucao: list[EvolucaoGenAi]
    modelos: list[ModeloGenAi]
    comparacao_periodo_anterior: ComparacaoPeriodoGenAi | None = None


class PerguntaHistoricoGenAi(GenAiStrictModel):
    request_id: str
    iniciada_em: datetime
    rota: str
    status: Literal["sucesso", "erro", "timeout", "cancelada", "em_andamento"]
    duracao_ms: int | None = Field(default=None, ge=0)
    cache_hit: bool
    chamadas_modelo: int = Field(ge=0)
    falhas_modelo: int = Field(default=0, ge=0)
    status_chamadas: dict[Literal["sucesso", "erro", "timeout"], int] = Field(default_factory=dict)
    modelos: list[str] = Field(default_factory=list)
    referencia_paga: float | None = Field(default=None, ge=0)
    chamadas_com_referencia: int = Field(default=0, ge=0)
    resultado: Literal[
        "com_dados", "sem_resultados", "pediu_esclarecimento", "fora_do_escopo",
        "resposta_de_ajuda", "nao_registrado",
    ] | None = None
    causa: str | None = None
    etapa_falha: str | None = None
    provedor_falho: str | None = None
    recuperada: bool = False
    em_andamento: bool = False
    pendente_atrasada: bool = False
    tokens_entrada: int | None = Field(default=None, ge=0)
    tokens_saida: int | None = Field(default=None, ge=0)
    tentativas_com_tokens_entrada: int | None = Field(default=None, ge=0)
    tentativas_com_tokens_saida: int | None = Field(default=None, ge=0)
    custo_estimado: float | None = Field(default=None, ge=0)
    moeda: Literal["USD"] | None = None
    tentativas_com_custo: int = Field(ge=0)
    tentativas_total: int = Field(ge=0)


class HistoricoGenAi(GenAiStrictModel):
    pagina: int = Field(ge=1)
    tamanho_pagina: int = Field(ge=1, le=100)
    total: int = Field(ge=0)
    itens: list[PerguntaHistoricoGenAi]


class EtapaGenAi(GenAiStrictModel):
    nome: str
    duracao_ms: int = Field(ge=0)
    status: Literal["sucesso", "erro", "timeout"]


class TentativaGenAi(GenAiStrictModel):
    numero_tentativa: int = Field(ge=1)
    provedor: str
    modelo: str
    duracao_ms: int = Field(ge=0)
    status: Literal["sucesso", "erro", "timeout"]
    tokens_entrada: int | None = Field(default=None, ge=0)
    tokens_saida: int | None = Field(default=None, ge=0)
    custo_estimado: float | None = Field(default=None, ge=0)
    moeda: Literal["USD"] | None = None
    codigo_erro: str | None = None
    fallback: bool
    recuperada: bool = False


class DetalheAdminGenAi(GenAiStrictModel):
    request_id: str
    iniciada_em: datetime
    finalizada_em: datetime | None
    rota: str
    status: Literal["sucesso", "erro", "timeout", "cancelada", "em_andamento"]
    duracao_total_ms: int | None = Field(default=None, ge=0)
    cache_hit: bool
    origem: str | None
    filtros: dict[str, Any]
    pergunta_referencia: str | None = None
    etapas: list[EtapaGenAi]
    tentativas: list[TentativaGenAi]
    sql_gerado: str | None
    sql_executado: str | None
    linhas_retornadas: int | None = Field(default=None, ge=0)
    resultado: Literal[
        "com_dados", "sem_resultados", "pediu_esclarecimento", "fora_do_escopo",
        "resposta_de_ajuda", "nao_registrado",
    ] | None = None
    causa: str | None = None
    etapa_falha: str | None = None
    provedor_falho: str | None = None
    recebeu_resposta: bool = False
    recuperada: bool = False
    em_andamento: bool = False
    pendente_atrasada: bool = False
    primeiro_progresso_ms: int | None = Field(default=None, ge=0)
    resposta_final_ms: int | None = Field(default=None, ge=0)
    concordancia_referencia: Literal["concordante", "divergente", "sem_avaliacao"] = "sem_avaliacao"


class DetalheProprioGenAi(GenAiStrictModel):
    request_id: str
    duracao_ms: int | None = Field(default=None, ge=0)
    origem: str | None
    filtros: dict[str, Any]
    sql_executado: str | None
    linhas_retornadas: int | None = Field(default=None, ge=0)


class ContextoPerguntaGenAi(GenAiStrictModel):
    question: str = Field(min_length=1, max_length=1000)
    metric: str | None = Field(default=None, max_length=160)
    unit: str | None = Field(default=None, max_length=100)
    period: str | None = Field(default=None, max_length=160)
    population: str | None = Field(default=None, max_length=300)

    @field_validator("question")
    @classmethod
    def limpar_pergunta(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A pergunta não pode ser vazia.")
        return value


class PerguntaGenAi(GenAiStrictModel):
    question: str = Field(min_length=1, max_length=1000)
    context: list[ContextoPerguntaGenAi] = Field(default_factory=list, max_length=10)
    conversation_id: str | None = Field(default=None, min_length=12, max_length=80)

    @field_validator("question")
    @classmethod
    def limpar_pergunta(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("A pergunta não pode ser vazia.")
        return value
