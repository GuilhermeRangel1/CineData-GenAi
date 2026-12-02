"""Rotas públicas da aplicação GenAI."""

import asyncio
import hmac
import json
import logging
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app.agent import AgentClarification, AgentError, AgentGuardrail, AgentService, AgentUnsupported
from app.agent_models import ConversationContext
from app.config import get_settings
from app.errors import (
    GoldDatabaseError,
    ProviderConfigurationError,
    ProviderTransientError,
    QueryTimeoutError,
)
from app.evaluation_cases import find_evaluation_case
from app.gold_database import GoldDatabase, TursoGoldDatabase, unpack_packaged_gold
from app.insight_service import InsightService
from app.observability import QuestionTrace, get_telemetry_store
from app.provider_router import ProviderRouter, build_provider_router, configured_providers
from app.response_cache import ResponseCache, make_cache_key
from app.semantic_search import SynopsisSearchIndex
from app.sql_executor import GoldQueryExecutor

router = APIRouter()
v1_router = APIRouter()
logger = logging.getLogger(__name__)
PROVIDER_SETUP_MESSAGE = (
    "Para consultar os dados dos filmes, configure um provedor de IA em genai/.env: "
    "GENAI_GEMINI_API_KEY ou a chave e o modelo do Groq/OpenRouter. "
    "Depois recrie o serviço GenAI."
)


class ConversationTurn(BaseModel):
    """Contexto resumido no navegador e descartado após a requisição."""

    question: str = Field(min_length=1, max_length=1000)
    metric: str | None = Field(default=None, max_length=160)
    unit: str | None = Field(default=None, max_length=100)
    period: str | None = Field(default=None, max_length=160)
    population: str | None = Field(default=None, max_length=300)


class QuestionRequest(BaseModel):
    """Entrada pública para uma pergunta analítica."""

    question: str = Field(min_length=1, max_length=1000)
    context: list[ConversationTurn] = Field(default_factory=list, max_length=10)
    conversation_id: str | None = Field(default=None, min_length=12, max_length=80)

    @field_validator("question")
    @classmethod
    def question_must_not_be_blank(cls, value: str) -> str:
        """Remove espaços externos e rejeita perguntas sem conteúdo."""

        normalized = value.strip()
        if not normalized:
            raise ValueError("A pergunta não pode ser vazia.")
        return normalized


class QuestionMetadata(BaseModel):
    """Metadados semânticos e operacionais da consulta executada."""

    source: Literal["gold", "platform", "semantic", "mixed"] = "gold"
    query_id: str | None = None
    metric: str | None = None
    unit: str | None = None
    period: str | None = None
    population: str | None = None
    limitations: str | None = None
    columns: list[str]
    row_count: int
    truncated: bool
    tool_calls: int
    cached: bool = False
    request_id: str


class QuestionResponse(BaseModel):
    """Resposta pública com texto, evidência tabular e contexto da métrica."""

    status: Literal["success"] = "success"
    answer: str
    rows: list[dict[str, Any]]
    insights: list[str]
    metadata: QuestionMetadata


def _stream_event(event_type: str, **payload: Any) -> str:
    """Serializa um evento NDJSON pequeno para consumo incremental no navegador."""

    return json.dumps({"type": event_type, **payload}, ensure_ascii=False) + "\n"


def _stage_for_response(response: QuestionResponse) -> str:
    if response.metadata.cached:
        return "cache"
    if response.metadata.source == "platform":
        return "guide"
    if response.metadata.source in {"semantic", "mixed"}:
        return "hybrid"
    return "preparing"


def _finish_for_error(telemetry: QuestionTrace, content: dict[str, Any]) -> None:
    error = content.get("error")
    error_code = error.get("code") if isinstance(error, dict) else None
    telemetry.final_stage = "falha"
    telemetry.outcome = (
        "pediu_esclarecimento" if error_code == "ambiguous_question"
        else "fora_do_escopo" if error_code == "unsupported_question"
        else "nao_registrado"
    )
    telemetry.record_error(error_code)
    telemetry.mark_final_response()
    telemetry.finish("timeout" if error_code == "query_timeout" else "erro")


def _json_response_body(response: JSONResponse) -> dict[str, Any]:
    try:
        content = json.loads(bytes(response.body).decode("utf-8"))
        return content if isinstance(content, dict) else {}
    except (AttributeError, json.JSONDecodeError, UnicodeDecodeError):
        return {}


def _finish_for_result(
    telemetry: QuestionTrace,
    result: QuestionResponse | JSONResponse,
) -> None:
    if isinstance(result, JSONResponse):
        _finish_for_error(telemetry, _json_response_body(result))
        return
    telemetry.cache_hit = result.metadata.cached
    telemetry.final_stage = _stage_for_response(result)
    telemetry.set_response(
        source=result.metadata.source,
        query_id=result.metadata.query_id,
        filters={
            key: value
            for key, value in {
                "metric": result.metadata.metric,
                "unit": result.metadata.unit,
                "period": result.metadata.period,
                "population": result.metadata.population,
            }.items()
            if value is not None
        },
        outcome=(
            "resposta_de_ajuda" if result.metadata.source == "platform"
            else "sem_resultados" if not result.rows
            else "com_dados"
        ),
        recovered=telemetry.recovered,
    )
    telemetry.mark_final_response()
    telemetry.finish("sucesso")


class _UnconfiguredModel:
    """Permite apenas respostas do guia local quando não há provedor configurado."""

    def complete(self, messages, tools):
        raise ProviderConfigurationError("Nenhum provedor de IA foi configurado.")


@lru_cache(maxsize=1)
def get_agent_service() -> AgentService:
    """Reutiliza o agente e a saúde das rotas; transportes têm escopo por chamada."""

    settings = get_settings()
    available = configured_providers(settings)
    model = build_provider_router(settings) if available else _UnconfiguredModel()
    database_path = (
        unpack_packaged_gold() if settings.packaged_gold_enabled else settings.gold_database_path
    )
    database = GoldDatabase(database_path, settings.gold_timeout_seconds)
    if (
        not settings.packaged_gold_enabled
        and settings.gold_remote_url
        and settings.gold_remote_token
    ):
        database = TursoGoldDatabase(
            settings.gold_remote_url,
            settings.gold_remote_token.get_secret_value(),
            settings.gold_remote_revision,
            settings.gold_timeout_seconds,
        )
    executor = GoldQueryExecutor(
        database,
        timeout_seconds=settings.gold_timeout_seconds,
        complex_timeout_seconds=settings.gold_complex_timeout_seconds,
        pair_query_timeout_seconds=settings.gold_pair_query_timeout_seconds,
    )
    return AgentService(
        model,
        executor,
        insight_service=InsightService(model),
        semantic_search=SynopsisSearchIndex(database),
        provider_configured=bool(available),
        tmdb_api_token=(
            settings.tmdb_api_token.get_secret_value() if settings.tmdb_api_token else None
        ),
    )


@lru_cache(maxsize=1)
def get_response_cache() -> ResponseCache:
    """Reutiliza um cache local, sem persistir conversas após reiniciar o serviço."""

    settings = get_settings()
    return ResponseCache(ttl_seconds=settings.response_cache_ttl_seconds)


@lru_cache(maxsize=1)
def get_canonical_response_cache() -> ResponseCache:
    """Reutiliza respostas públicas das perguntas completas da Ajuda."""

    settings = get_settings()
    return ResponseCache(
        ttl_seconds=settings.canonical_response_cache_ttl_seconds,
        max_entries=32,
    )


@router.get("/health", tags=["operational"])
def health() -> dict[str, str]:
    """Indica que o processo HTTP está ativo."""

    return {"status": "ok"}


@v1_router.get("/capabilities", tags=["operational"])
def capabilities() -> dict[str, bool]:
    """Expõe apenas a disponibilidade das consultas, nunca a chave."""

    return {"analytics_available": bool(configured_providers(get_settings()))}


@v1_router.post("/questions", response_model=QuestionResponse, tags=["questions"])
def answer_question(
    payload: QuestionRequest,
    service: AgentService = Depends(get_agent_service),  # noqa: B008
    response: Response = None,  # type: ignore[assignment]
) -> QuestionResponse | JSONResponse:
    """Responde e registra a conclusão operacional sem armazenar a pergunta."""
    if not get_settings().public_questions_enabled:
        raise HTTPException(status_code=401, detail="Entre na sua conta para usar o chatbot.")

    telemetry = _new_trace(route="/questions")
    if response is not None:
        response.headers["X-Request-ID"] = telemetry.request_id
    try:
        result = _run_question(payload, service, telemetry)
    except HTTPException as exc:
        telemetry.final_stage = "falha"
        telemetry.record_error(
            "query_timeout" if exc.status_code == 504
            else "gold_unavailable" if exc.status_code == 503
            else "agent_error" if exc.status_code == 502
            else "internal_error"
        )
        telemetry.mark_final_response()
        telemetry.finish("timeout" if exc.status_code == 504 else "erro")
        exc.headers = {**(exc.headers or {}), "X-Request-ID": telemetry.request_id}
        raise
    except Exception:
        telemetry.final_stage = "falha"
        telemetry.record_error("internal_error")
        telemetry.mark_final_response()
        telemetry.finish("erro")
        raise

    _finish_for_result(telemetry, result)
    if isinstance(result, JSONResponse):
        result.headers["X-Request-ID"] = telemetry.request_id
    return result


def _new_trace(route: str, owner_user_id: str | None = None) -> QuestionTrace:
    settings = get_settings()
    return QuestionTrace(
        request_id=str(uuid4()),
        route=route,
        owner_user_id=owner_user_id,
        store=get_telemetry_store(),
        pricing_json=settings.model_pricing_json,
    )


def _run_question(
    payload: QuestionRequest,
    service: AgentService,
    telemetry: QuestionTrace,
) -> QuestionResponse | JSONResponse:
    with telemetry.activate():
        return _answer_question(payload, service, telemetry)


def _validate_internal_token(
    x_cinedata_internal_token: str | None = Header(default=None, alias="X-CineData-Internal-Token"),
) -> None:
    configured = get_settings().internal_token
    if configured is None or not configured.get_secret_value().strip():
        raise HTTPException(status_code=503, detail="A integração interna não está habilitada.")
    if x_cinedata_internal_token is None or not hmac.compare_digest(
        x_cinedata_internal_token, configured.get_secret_value()
    ):
        raise HTTPException(status_code=401, detail="Credencial interna inválida.")


def _reserve_daily_question() -> None:
    limit = get_settings().daily_question_limit
    if limit is None:
        return
    if not get_telemetry_store().reserve_daily_question(limit):
        raise HTTPException(status_code=429, detail="O limite diário da demonstração foi atingido.")


@v1_router.post("/internal/questions", response_model=QuestionResponse, tags=["internal"])
def internal_answer_question(
    payload: QuestionRequest,
    service: AgentService = Depends(get_agent_service),  # noqa: B008
    _: None = Depends(_validate_internal_token),
    owner_user_id: str | None = Header(default=None, alias="X-CineData-User-ID"),
) -> QuestionResponse | JSONResponse:
    """Internal backend proxy that can bind a validated account to the request."""
    _reserve_daily_question()

    telemetry = _new_trace("/questions", owner_user_id)
    try:
        result = _run_question(payload, service, telemetry)
    except HTTPException as exc:
        telemetry.final_stage = "falha"
        telemetry.record_error(
            "query_timeout" if exc.status_code == 504
            else "gold_unavailable" if exc.status_code == 503
            else "agent_error" if exc.status_code == 502
            else "internal_error"
        )
        telemetry.mark_final_response()
        telemetry.finish("timeout" if exc.status_code == 504 else "erro")
        exc.headers = {**(exc.headers or {}), "X-Request-ID": telemetry.request_id}
        raise
    except Exception:
        telemetry.final_stage = "falha"
        telemetry.record_error("internal_error")
        telemetry.mark_final_response()
        telemetry.finish("erro")
        raise
    _finish_for_result(telemetry, result)
    if isinstance(result, JSONResponse):
        result.headers["X-Request-ID"] = telemetry.request_id
    return result


def _answer_question(
    payload: QuestionRequest,
    service: AgentService,
    telemetry: QuestionTrace,
) -> QuestionResponse | JSONResponse:
    """Perform the answer work for REST and streaming routes under one ID."""

    context = tuple(
        ConversationContext(
            question=turn.question.strip(),
            metric=turn.metric,
            unit=turn.unit,
            period=turn.period,
            population=turn.population,
        )
        for turn in payload.context
    )
    cache_key = None
    fixed_case = find_evaluation_case(payload.question)
    shared_case_id = fixed_case.query_id if fixed_case is not None else None
    effective_context = () if shared_case_id else context
    response_cache = get_canonical_response_cache() if shared_case_id else get_response_cache()
    if (
        (payload.conversation_id or shared_case_id)
        and isinstance(service, AgentService)
        and service.provider_configured
        and not service.model_only
    ):
        settings = get_settings()
        try:
            rules_version = (
                f"{settings.response_cache_rules_version}:{datetime.now(UTC).date().isoformat()}"
            )
            cache_key = make_cache_key(
                conversation_id=(
                    f"fixed:{shared_case_id}" if shared_case_id else payload.conversation_id or ""
                ),
                question=payload.question,
                context=effective_context,
                gold_revision=service.executor.database.revision,
                rules_version=rules_version,
            )
        except OSError:
            cache_key = None
    with telemetry.stage("cache"):
        cached_response = response_cache.get(cache_key) if cache_key else None
    telemetry.cache_hit = cached_response is not None

    try:
        scope = (
            service.model.question_scope()
            if isinstance(service, AgentService)
            and isinstance(getattr(service, "model", None), ProviderRouter)
            else nullcontext()
        )
        if cached_response is not None:
            response = cached_response
            telemetry.final_stage = "cache"
        else:
            with scope, telemetry.stage("agente"):
                response = service.answer(payload.question, effective_context)
    except GoldDatabaseError as exc:
        raise HTTPException(
            status_code=503, detail="A base de filmes não está disponível."
        ) from exc
    except ProviderConfigurationError:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "error": {
                    "code": "provider_not_configured",
                    "message": PROVIDER_SETUP_MESSAGE,
                    "details": None,
                },
            },
        )
    except ProviderTransientError:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "error": {
                    "code": "provider_unavailable",
                    "message": (
                        "Os provedores de IA estão temporariamente indisponíveis. "
                        "Tente novamente em breve."
                    ),
                    "details": None,
                },
            },
        )
    except AgentClarification as exc:
        return JSONResponse(
            status_code=422,
            content={
                "status": "clarification",
                "error": {
                    "code": "ambiguous_question",
                    "message": str(exc),
                    "details": None,
                },
            },
        )
    except AgentGuardrail as exc:
        return JSONResponse(
            status_code=422,
            content={
                "status": "error",
                "error": {
                    "code": "guardrail_rejected",
                    "message": str(exc),
                    "details": None,
                },
            },
        )
    except AgentUnsupported as exc:
        return JSONResponse(
            status_code=422,
            content={
                "status": "error",
                "error": {
                    "code": "unsupported_question",
                    "message": str(exc),
                    "details": None,
                },
            },
        )
    except QueryTimeoutError:
        logger.warning("Consulta GenAI excedeu o tempo máximo.")
        return JSONResponse(
            status_code=504,
            content={
                "status": "error",
                "error": {
                    "code": "query_timeout",
                    "message": (
                        "A consulta levou mais tempo que o limite. "
                        "Tente uma pergunta mais específica."
                    ),
                    "details": None,
                },
            },
        )
    except AgentError as exc:
        logger.warning("Pergunta GenAI rejeitada (%s).", type(exc).__name__)
        raise HTTPException(
            status_code=502, detail="Não foi possível concluir a pergunta."
        ) from exc

    if cache_key and cached_response is None:
        response_cache.put(cache_key, response)

    return QuestionResponse(
        status="success",
        answer=response.answer,
        rows=list(response.rows),
        insights=list(response.insights),
        metadata=QuestionMetadata(
            source=response.source,
            query_id=response.query_id,
            metric=response.metric,
            unit=response.unit,
            period=response.period,
            population=response.population,
            limitations=response.limitations,
            columns=list(response.columns),
            row_count=len(response.rows),
            truncated=response.truncated,
            tool_calls=response.tool_calls,
            cached=cached_response is not None,
            request_id=telemetry.request_id,
        ),
    )


@v1_router.post("/questions/stream", tags=["questions"])
async def stream_answer_question(
    payload: QuestionRequest,
    service: AgentService = Depends(get_agent_service),  # noqa: B008
) -> StreamingResponse:
    """Entrega progresso e resultado no mesmo fluxo sem expor detalhes internos."""
    if not get_settings().public_questions_enabled:
        raise HTTPException(status_code=401, detail="Entre na sua conta para usar o chatbot.")

    return await _stream_question(payload, service, owner_user_id=None)


@v1_router.post("/internal/questions/stream", tags=["internal"])
async def internal_stream_answer_question(
    payload: QuestionRequest,
    service: AgentService = Depends(get_agent_service),  # noqa: B008
    _: None = Depends(_validate_internal_token),
    owner_user_id: str | None = Header(default=None, alias="X-CineData-User-ID"),
) -> StreamingResponse:
    """Internal streaming proxy with owner binding from the authenticated backend."""
    await asyncio.to_thread(_reserve_daily_question)

    return await _stream_question(payload, service, owner_user_id=owner_user_id)


@v1_router.get("/internal/observability/resumo", tags=["internal"])
async def internal_observability_summary(
    _: None = Depends(_validate_internal_token),
    periodo_dias: Literal["7", "30", "90"] = "30",
) -> dict[str, Any]:
    """Read aggregate telemetry for the authenticated CineData backend only."""

    today = datetime.now(UTC).date()
    period_days = int(periodo_dias)
    first_day = today - (timedelta(days=period_days - 1))
    start = datetime.combine(first_day, datetime.min.time(), UTC).isoformat(timespec="milliseconds")
    end = datetime.combine(today + timedelta(days=1), datetime.min.time(), UTC).isoformat(
        timespec="milliseconds"
    )
    store = get_telemetry_store()
    return await asyncio.to_thread(store.summary, start=start, end=end, period_days=period_days)


@v1_router.get("/internal/observability/perguntas", tags=["internal"])
async def internal_observability_requests(
    _: None = Depends(_validate_internal_token),
    periodo_dias: Literal["7", "30", "90"] = "30",
    rota: str | None = Query(default=None, pattern=r"^/(questions|questions/stream)$"),
    provedor: str | None = Query(default=None, max_length=80),
    modelo: str | None = Query(default=None, max_length=160),
    status: Literal[
        "sucesso", "concluida_sem_falhas", "concluida_com_falhas", "erro", "timeout",
        "cancelada", "sem_resposta"
    ] | None = None,
    cache: Literal["sim", "nao"] | None = None,
    status_chamada: Literal["sucesso", "erro", "timeout", "falha"] | None = None,
    resultado: Literal[
        "com_dados", "sem_resultados", "pediu_esclarecimento", "fora_do_escopo",
        "resposta_de_ajuda", "nao_registrado",
    ] | None = None,
    avaliacao: Literal["avaliada", "divergente", "sem_avaliacao"] | None = None,
    request_id: UUID | None = None,
    pagina: int = Query(default=1, ge=1),
    tamanho_pagina: int = Query(default=25, ge=1, le=100),
) -> dict[str, Any]:
    """Return bounded, newest-first request history for the admin backend."""

    today = datetime.now(UTC).date()
    first_day = today - timedelta(days=int(periodo_dias) - 1)
    start = datetime.combine(first_day, datetime.min.time(), UTC).isoformat(timespec="milliseconds")
    end = datetime.combine(today + timedelta(days=1), datetime.min.time(), UTC).isoformat(
        timespec="milliseconds"
    )
    total, items = await asyncio.to_thread(
        get_telemetry_store().list_requests,
        start=start,
        end=end,
        route=rota,
        provider=provedor,
        model=modelo,
        status=status,
        cache_hit=cache == "sim" if cache is not None else None,
        attempt_status=status_chamada,
        outcome=resultado,
        verification=avaliacao,
        request_id=str(request_id) if request_id else None,
        page=pagina,
        page_size=tamanho_pagina,
    )
    return {
        "pagina": pagina,
        "tamanho_pagina": tamanho_pagina,
        "total": total,
        "itens": items,
    }


@v1_router.get("/internal/observability/perguntas/{request_id}", tags=["internal"])
async def internal_observability_detail(
    request_id: UUID,
    _: None = Depends(_validate_internal_token),
) -> dict[str, Any]:
    detail = await asyncio.to_thread(get_telemetry_store().get_detail, str(request_id))
    if detail is None:
        raise HTTPException(status_code=404, detail="Registro não encontrado.")
    return detail


@v1_router.get(
    "/internal/observability/perguntas/{request_id}/detalhes-proprios",
    tags=["internal"],
)
async def internal_owner_question_detail(
    request_id: UUID,
    _: None = Depends(_validate_internal_token),
    owner_user_id: str = Header(min_length=1, max_length=32, alias="X-CineData-User-ID"),
) -> dict[str, Any]:
    detail = await asyncio.to_thread(
        get_telemetry_store().get_owner_detail, str(request_id), owner_user_id
    )
    if detail is None:
        raise HTTPException(status_code=404, detail="Registro não encontrado.")
    return detail


async def _stream_question(
    payload: QuestionRequest,
    service: AgentService,
    *,
    owner_user_id: str | None,
) -> StreamingResponse:
    telemetry = await asyncio.to_thread(_new_trace, "/questions/stream", owner_user_id)

    async def events():
        try:
            telemetry.mark_first_progress()
            yield _stream_event(
                "progress",
                request_id=telemetry.request_id,
                stage="understanding",
                message="Entendendo sua pergunta…",
            )
            yield _stream_event(
                "progress",
                request_id=telemetry.request_id,
                stage="searching",
                message="Buscando as informações certas…",
            )
            try:
                result = await asyncio.to_thread(_run_question, payload, service, telemetry)
            except HTTPException as exc:
                telemetry.final_stage = "falha"
                telemetry.record_error(
                    "query_timeout" if exc.status_code == 504
                    else "gold_unavailable" if exc.status_code == 503
                    else "agent_error" if exc.status_code == 502
                    else "internal_error"
                )
                telemetry.mark_final_response()
                await asyncio.to_thread(
                    telemetry.finish,
                    "timeout" if exc.status_code == 504 else "erro",
                )
                yield _stream_event(
                    "error",
                    request_id=telemetry.request_id,
                    status=exc.status_code,
                    error={
                        "code": "service_error",
                        "message": str(exc.detail),
                        "details": None,
                    },
                )
                return
            except Exception:
                telemetry.final_stage = "falha"
                telemetry.record_error("internal_error")
                telemetry.mark_final_response()
                await asyncio.to_thread(telemetry.finish, "erro")
                logger.error("Falha inesperada no fluxo de progresso GenAI.")
                yield _stream_event(
                    "error",
                    request_id=telemetry.request_id,
                    status=500,
                    error={
                        "code": "stream_error",
                        "message": "Não foi possível concluir a pergunta.",
                        "details": None,
                    },
                )
                return

            if isinstance(result, JSONResponse):
                content = _json_response_body(result)
                await asyncio.to_thread(_finish_for_error, telemetry, content)
                yield _stream_event(
                    "error",
                    request_id=telemetry.request_id,
                    status=result.status_code,
                    error=content.get(
                        "error",
                        {
                            "code": "request_error",
                            "message": "Não foi possível concluir a pergunta.",
                            "details": None,
                        },
                    ),
                )
                return

            stage = _stage_for_response(result)
            if stage == "cache":
                message = "Resposta recente encontrada…"
            elif stage == "guide":
                message = "Preparando a orientação do CineData…"
            elif stage == "hybrid":
                message = "Relacionando catálogo e sinopses…"
            else:
                message = "Organizando os dados encontrados…"

            yield _stream_event(
                "progress",
                request_id=telemetry.request_id,
                stage=stage,
                message=message,
            )
            if telemetry.first_progress_ms is None:
                telemetry.mark_first_progress()
            telemetry.mark_final_response()
            await asyncio.to_thread(_finish_for_result, telemetry, result)
            yield _stream_event(
                "result",
                request_id=telemetry.request_id,
                data=result.model_dump(mode="json"),
            )
        finally:
            if not telemetry._finished:
                telemetry.final_stage = "cancelada"
                await asyncio.to_thread(telemetry.finish, "cancelada")

    return StreamingResponse(
        events(),
        media_type="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "X-Request-ID": telemetry.request_id,
        },
    )
