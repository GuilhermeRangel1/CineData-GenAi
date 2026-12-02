"""Authenticated backend-to-GenAI calls for chat and observability."""

from collections.abc import AsyncIterator
from typing import Any

import httpx
from fastapi.responses import Response, StreamingResponse
from pydantic import SecretStr

from app.core.errors import GenAiRequestNotFoundError, GenAiServiceUnavailableError


class GenAiGateway:
    def __init__(
        self,
        base_url: str,
        internal_token: SecretStr | None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._internal_token = (
            internal_token.get_secret_value().strip()
            if internal_token and internal_token.get_secret_value().strip()
            else None
        )
        self._transport = transport

    @property
    def internal_enabled(self) -> bool:
        return self._internal_token is not None

    def _internal_headers(self) -> dict[str, str]:
        if not self._internal_token:
            raise GenAiServiceUnavailableError
        return {"X-CineData-Internal-Token": self._internal_token}

    async def _private_get(
        self,
        path: str,
        params: dict[str, Any],
        extra_headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        headers = {**self._internal_headers(), **(extra_headers or {})}
        try:
            async with httpx.AsyncClient(
                timeout=8,
                transport=self._transport,
            ) as client:
                response = await client.get(
                    f"{self._base_url}{path}", params=params, headers=headers
                )
        except httpx.HTTPError as error:
            raise GenAiServiceUnavailableError from error
        if response.status_code == 404:
            raise GenAiRequestNotFoundError
        if response.status_code >= 500:
            raise GenAiServiceUnavailableError
        if response.status_code != 200:
            raise GenAiServiceUnavailableError
        try:
            payload = response.json()
        except ValueError as error:
            raise GenAiServiceUnavailableError from error
        if not isinstance(payload, dict):
            raise GenAiServiceUnavailableError
        return payload

    async def obter_resumo(self, periodo_dias: int) -> dict[str, Any]:
        return await self._private_get(
            "/internal/observability/resumo", {"periodo_dias": periodo_dias}
        )

    async def listar_perguntas(self, params: dict[str, Any]) -> dict[str, Any]:
        return await self._private_get(
            "/internal/observability/perguntas",
            {key: value for key, value in params.items() if value is not None},
        )

    async def obter_detalhe(self, request_id: str) -> dict[str, Any]:
        from uuid import UUID

        request_id = str(UUID(request_id))
        path = f"/internal/observability/perguntas/{request_id}"
        return await self._private_get(path, {})

    async def obter_detalhe_proprio(self, request_id: str, user_id: str) -> dict[str, Any]:
        from uuid import UUID

        request_id = str(UUID(request_id))
        path = f"/internal/observability/perguntas/{request_id}/detalhes-proprios"
        return await self._private_get(path, {}, extra_headers={"X-CineData-User-ID": user_id})

    def _question_route(self, stream: bool) -> str:
        if self._internal_token:
            suffix = "/internal/questions/stream" if stream else "/internal/questions"
        else:
            suffix = "/questions/stream" if stream else "/questions"
        return f"{self._base_url}{suffix}"

    def _question_headers(self, user_id: str) -> dict[str, str]:
        if not self._internal_token:
            return {}
        return {
            "X-CineData-Internal-Token": self._internal_token,
            "X-CineData-User-ID": user_id,
        }

    async def perguntar(self, payload: dict[str, Any], user_id: str) -> Response:
        try:
            async with httpx.AsyncClient(timeout=60, transport=self._transport) as client:
                upstream = await client.post(
                    self._question_route(stream=False),
                    json=payload,
                    headers=self._question_headers(user_id),
                )
        except httpx.HTTPError as error:
            raise GenAiServiceUnavailableError from error
        headers = {}
        if request_id := upstream.headers.get("x-request-id"):
            headers["X-Request-ID"] = request_id
        content = upstream.content
        if not self._internal_token:
            try:
                body = upstream.json()
                metadata = body.get("metadata") if isinstance(body, dict) else None
                if isinstance(metadata, dict):
                    metadata.pop("request_id", None)
                    import json

                    content = json.dumps(body, ensure_ascii=False).encode("utf-8")
            except ValueError:
                pass
        return Response(
            content=content,
            status_code=upstream.status_code,
            media_type=upstream.headers.get("content-type", "application/json"),
            headers=headers,
        )

    async def perguntar_stream(self, payload: dict[str, Any], user_id: str) -> StreamingResponse:
        client = httpx.AsyncClient(
            timeout=httpx.Timeout(60, connect=5, pool=5),
            transport=self._transport,
        )
        request = client.build_request(
            "POST",
            self._question_route(stream=True),
            json=payload,
            headers=self._question_headers(user_id),
        )
        try:
            upstream = await client.send(request, stream=True)
        except httpx.HTTPError as error:
            await client.aclose()
            raise GenAiServiceUnavailableError from error

        async def body() -> AsyncIterator[bytes]:
            buffer = b""
            try:
                async for chunk in upstream.aiter_bytes():
                    buffer += chunk
                    while b"\n" in buffer:
                        line, buffer = buffer.split(b"\n", 1)
                        yield self._stream_line(line + b"\n")
                if buffer:
                    yield self._stream_line(buffer)
            finally:
                await upstream.aclose()
                await client.aclose()

        headers = {
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        }
        if request_id := upstream.headers.get("x-request-id"):
            headers["X-Request-ID"] = request_id
        return StreamingResponse(
            body(),
            status_code=upstream.status_code,
            media_type=upstream.headers.get("content-type", "application/x-ndjson"),
            headers=headers,
        )

    def _stream_line(self, line: bytes) -> bytes:
        if self._internal_token:
            return line
        import json

        try:
            event = json.loads(line)
        except (json.JSONDecodeError, UnicodeDecodeError):
            return line
        if isinstance(event, dict) and event.get("type") == "result":
            result = event.get("data")
            metadata = result.get("metadata") if isinstance(result, dict) else None
            if isinstance(metadata, dict):
                metadata.pop("request_id", None)
                return (json.dumps(event, ensure_ascii=False) + "\n").encode("utf-8")
        return line
