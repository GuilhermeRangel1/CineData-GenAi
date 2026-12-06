"""Rotas públicas de cadastro e login local."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import TokenInvalidoError
from app.db.session import get_db
from app.users import refresh_sessions
from app.users.dependencies import get_current_user
from app.users.models import User
from app.users.profile_services import PerfilPublicoService
from app.users.schemas import (
    CredenciaisLogin,
    PerfilProprio,
    TokenAcesso,
    UsuarioAtualizacao,
    UsuarioCadastro,
    UsuarioLeitura,
)
from app.users.services import AuthService
from app.users.tokens import criar_token_acesso

auth_router = APIRouter(prefix="/auth", tags=["autenticação"])


@auth_router.get("/sessao", response_model=UsuarioLeitura)
async def obter_sessao(usuario: Annotated[User, Depends(get_current_user)]) -> User:
    """Valida a sessão e retorna o perfil e o papel atuais da conta."""

    return usuario


@auth_router.get("/perfil", response_model=PerfilProprio)
async def obter_perfil_proprio(
    session: Annotated[AsyncSession, Depends(get_db)],
    usuario: Annotated[User, Depends(get_current_user)],
) -> PerfilProprio:
    """Retorna a visão completa do perfil para a própria conta autenticada."""

    return await PerfilPublicoService(session).obter_proprio(usuario.id)


@auth_router.post("/cadastro", response_model=UsuarioLeitura, status_code=status.HTTP_201_CREATED)
async def cadastrar(
    dados: UsuarioCadastro,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> UsuarioLeitura:
    """Cria uma conta pública sempre com papel de usuário comum."""

    return await AuthService(session).cadastrar(dados)


@auth_router.post("/login", response_model=TokenAcesso)
async def login(
    dados: CredenciaisLogin,
    request: Request,
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> TokenAcesso:
    """Emite o JWT e cria a sessão renovável para o navegador."""

    acesso = await AuthService(session).autenticar(dados)
    if request.headers.get("X-CineData-Session") == "1":
        token = await refresh_sessions.start(
            session, acesso.usuario.id, request.cookies.get(refresh_sessions.COOKIE)
        )
        refresh_sessions.set_refresh_cookie(request, response, token)
    return acesso


def require_session_header(request: Request) -> None:
    if request.headers.get("X-CineData-Session") != "1":
        raise HTTPException(status_code=403)


@auth_router.post(
    "/renovar", response_model=TokenAcesso, dependencies=[Depends(require_session_header)]
)
async def renovar(
    request: Request, response: Response, session: Annotated[AsyncSession, Depends(get_db)]
) -> TokenAcesso:
    previous = request.cookies.get(refresh_sessions.COOKIE)
    rotated = await refresh_sessions.rotate(session, previous) if previous else None
    if not rotated:
        raise TokenInvalidoError
    user_id, token = rotated
    usuario = await session.get(User, user_id)
    if usuario is None:
        raise TokenInvalidoError
    acesso = criar_token_acesso(usuario)
    await session.commit()
    refresh_sessions.set_refresh_cookie(request, response, token)
    return acesso


@auth_router.post("/sair", status_code=204, dependencies=[Depends(require_session_header)])
async def sair(
    request: Request, response: Response, session: Annotated[AsyncSession, Depends(get_db)]
) -> None:
    await refresh_sessions.revoke(session, request.cookies.get(refresh_sessions.COOKIE))
    await session.commit()
    refresh_sessions.set_refresh_cookie(request, response, None)


@auth_router.patch("/perfil", response_model=UsuarioLeitura)
async def atualizar_perfil(
    dados: UsuarioAtualizacao,
    session: Annotated[AsyncSession, Depends(get_db)],
    usuario: Annotated[User, Depends(get_current_user)],
) -> UsuarioLeitura:
    """Atualiza o nome ou a foto de perfil da conta autenticada."""

    return await AuthService(session).atualizar_perfil(usuario, dados)
