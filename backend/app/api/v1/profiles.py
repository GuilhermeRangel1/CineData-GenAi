"""Rotas públicas de perfis locais."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.users.profile_services import PerfilPublicoService
from app.users.schemas import ListaPublica, PerfilPublico

profiles_router = APIRouter(prefix="/perfis", tags=["perfis"])


@profiles_router.get("/{usuario_id}", response_model=PerfilPublico)
async def obter_perfil(
    usuario_id: Annotated[str, Path(min_length=1, max_length=32)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> PerfilPublico:
    """Expõe somente dados sociais intencionalmente públicos de uma conta."""

    return await PerfilPublicoService(session).obter(usuario_id)


@profiles_router.get("/{usuario_id}/listas", response_model=list[ListaPublica])
async def listar_listas_publicas(
    usuario_id: Annotated[str, Path(min_length=1, max_length=32)],
    session: Annotated[AsyncSession, Depends(get_db)],
    pagina: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
) -> list[ListaPublica]:
    return await PerfilPublicoService(session).listar_publicas(usuario_id, pagina)
