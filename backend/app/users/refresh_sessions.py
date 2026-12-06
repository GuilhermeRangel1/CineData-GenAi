"""Rotate browser sessions and keep only hashes of refresh tokens in the database."""

import os
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe

from fastapi import Request, Response
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.users.models import RefreshSession

COOKIE = "cinedata_refresh"
DURATION = timedelta(days=90)


def token_hash(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def set_refresh_cookie(request: Request, response: Response, token: str | None) -> None:
    secure = request.url.scheme == "https" or os.getenv("VERCEL") == "1"
    response.headers["Cache-Control"] = "no-store"
    response.set_cookie(
        COOKIE,
        token or "",
        max_age=int(DURATION.total_seconds()) if token else 0,
        path="/api/v1/auth",
        httponly=True,
        secure=secure,
        samesite="lax",
    )


async def revoke(session: AsyncSession, token: str | None) -> None:
    if token:
        await session.execute(
            delete(RefreshSession).where(RefreshSession.token_hash == token_hash(token))
        )


async def start(session: AsyncSession, user_id: str, previous: str | None) -> str:
    token = token_urlsafe(32)
    instant = now()
    await revoke(session, previous)
    await session.execute(delete(RefreshSession).where(RefreshSession.expires_at <= instant))
    session.add(RefreshSession(
        token_hash=token_hash(token), user_id=user_id, expires_at=instant + DURATION
    ))
    await session.commit()
    return token


async def rotate(session: AsyncSession, previous: str) -> tuple[str, str] | None:
    instant = now()
    token = token_urlsafe(32)
    user_id = await session.scalar(
        update(RefreshSession)
        .where(
            RefreshSession.token_hash == token_hash(previous),
            RefreshSession.expires_at > instant,
        )
        .values(token_hash=token_hash(token), expires_at=instant + DURATION)
        .returning(RefreshSession.user_id)
    )
    if not user_id:
        return None
    return user_id, token
