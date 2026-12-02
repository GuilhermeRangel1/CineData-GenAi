"""Authenticated GenAI chat and observability proxy routes."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response, StreamingResponse

from app.analytics.genai_schemas import (
    DetalheAdminGenAi,
    DetalheProprioGenAi,
    HistoricoGenAi,
    PerguntaGenAi,
    ResumoGenAi,
)
from app.core.config import Settings, get_settings
from app.integrations.genai import GenAiGateway
from app.users.dependencies import get_current_admin, get_current_user
from app.users.models import User

genai_admin_router = APIRouter(
    prefix="/admin/analytics/genai",
    tags=["analytics genai"],
)
genai_account_router = APIRouter(
    prefix="/minha-conta/genai",
    tags=["genai"],
)


def get_genai_gateway(settings: Annotated[Settings, Depends(get_settings)]) -> GenAiGateway:
    return GenAiGateway(settings.genai_internal_base_url, settings.genai_internal_token)


@genai_admin_router.get("/resumo", response_model=ResumoGenAi)
async def obter_resumo_genai(
    _admin: Annotated[User, Depends(get_current_admin)],
    gateway: Annotated[GenAiGateway, Depends(get_genai_gateway)],
    periodo_dias: Literal["7", "30", "90"] = "30",
) -> ResumoGenAi:
    return ResumoGenAi.model_validate(await gateway.obter_resumo(int(periodo_dias)))


@genai_admin_router.get("/perguntas", response_model=HistoricoGenAi)
async def listar_perguntas_genai(
    _admin: Annotated[User, Depends(get_current_admin)],
    gateway: Annotated[GenAiGateway, Depends(get_genai_gateway)],
    periodo_dias: Literal["7", "30", "90"] = "30",
    rota: Annotated[str | None, Query(pattern=r"^/(questions|questions/stream)$")] = None,
    provedor: Annotated[str | None, Query(max_length=80)] = None,
    modelo: Annotated[str | None, Query(max_length=160)] = None,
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
    pagina: Annotated[int, Query(ge=1)] = 1,
    tamanho_pagina: Annotated[int, Query(ge=1, le=100)] = 25,
) -> HistoricoGenAi:
    data = await gateway.listar_perguntas(
        {
            "periodo_dias": int(periodo_dias),
            "rota": rota,
            "provedor": provedor,
            "modelo": modelo,
            "status": status,
            "cache": cache,
            "status_chamada": status_chamada,
            "resultado": resultado,
            "avaliacao": avaliacao,
            "request_id": str(request_id) if request_id else None,
            "pagina": pagina,
            "tamanho_pagina": tamanho_pagina,
        }
    )
    return HistoricoGenAi.model_validate(data)


@genai_admin_router.get("/perguntas/{request_id}", response_model=DetalheAdminGenAi)
async def obter_detalhe_admin_genai(
    request_id: UUID,
    _admin: Annotated[User, Depends(get_current_admin)],
    gateway: Annotated[GenAiGateway, Depends(get_genai_gateway)],
) -> DetalheAdminGenAi:
    return DetalheAdminGenAi.model_validate(await gateway.obter_detalhe(str(request_id)))


@genai_account_router.post("/perguntas")
async def perguntar_genai_autenticado(
    data: PerguntaGenAi,
    user: Annotated[User, Depends(get_current_user)],
    gateway: Annotated[GenAiGateway, Depends(get_genai_gateway)],
) -> Response:
    return await gateway.perguntar(data.model_dump(exclude_none=True), user.id)


@genai_account_router.post("/perguntas/stream")
async def perguntar_genai_autenticado_stream(
    data: PerguntaGenAi,
    user: Annotated[User, Depends(get_current_user)],
    gateway: Annotated[GenAiGateway, Depends(get_genai_gateway)],
) -> StreamingResponse:
    return await gateway.perguntar_stream(data.model_dump(exclude_none=True), user.id)


@genai_account_router.get(
    "/perguntas/{request_id}/detalhes",
    response_model=DetalheProprioGenAi,
)
async def obter_detalhe_proprio_genai(
    request_id: UUID,
    user: Annotated[User, Depends(get_current_user)],
    gateway: Annotated[GenAiGateway, Depends(get_genai_gateway)],
) -> DetalheProprioGenAi:
    data = await gateway.obter_detalhe_proprio(str(request_id), user.id)
    return DetalheProprioGenAi.model_validate(data)
