"""HTTPX-mocked backend-to-GenAI proxy and internal read contracts."""

import gzip
import json

import httpx
import pytest
from pydantic import SecretStr

from app.core.errors import GenAiServiceUnavailableError
from app.integrations.genai import GenAiGateway


@pytest.mark.asyncio
async def test_stream_decodes_compressed_upstream() -> None:
    event = b'{"type":"result"}\n'
    gateway = GenAiGateway(
        "https://genai.example/api/v1",
        SecretStr("internal-secret"),
        transport=httpx.MockTransport(
            lambda request: httpx.Response(
                200,
                content=gzip.compress(event),
                headers={"Content-Encoding": "gzip", "Content-Type": "application/x-ndjson"},
            )
        ),
    )

    response = await gateway.perguntar_stream({"question": "Teste"}, "user")

    assert b"".join([chunk async for chunk in response.body_iterator]) == event


@pytest.mark.asyncio
async def test_admin_read_uses_service_token_and_encodes_query() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/v1/internal/observability/resumo"
        assert request.url.params["periodo_dias"] == "30"
        assert request.headers["X-CineData-Internal-Token"] == "internal-secret"
        return httpx.Response(200, json={"periodo_dias": 30})

    gateway = GenAiGateway(
        "http://genai:8000/api/v1",
        SecretStr("internal-secret"),
        transport=httpx.MockTransport(handler),
    )

    assert await gateway.obter_resumo(30) == {"periodo_dias": 30}


@pytest.mark.asyncio
async def test_history_filters_omit_null_query_parameters() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/internal/observability/perguntas")
        assert request.url.params["periodo_dias"] == "7"
        assert "status" not in request.url.params
        return httpx.Response(200, json={"pagina": 1, "itens": []})

    gateway = GenAiGateway(
        "http://genai:8000/api/v1",
        SecretStr("secret"),
        transport=httpx.MockTransport(handler),
    )
    assert await gateway.listar_perguntas({"periodo_dias": 7, "status": None}) == {
        "pagina": 1,
        "itens": [],
    }


@pytest.mark.asyncio
async def test_history_can_lookup_request_id_outside_period_filters() -> None:
    request_id = "3d2f0f11-9a32-45f0-bbc3-555555555555"

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["request_id"] == request_id
        assert request.url.params["resultado"] == "sem_resultados"
        assert request.url.params["status"] == "timeout"
        assert request.headers["X-CineData-Internal-Token"] == "secret"
        return httpx.Response(200, json={"pagina": 1, "total": 1, "itens": []})

    gateway = GenAiGateway(
        "http://genai:8000/api/v1",
        SecretStr("secret"),
        transport=httpx.MockTransport(handler),
    )
    result = await gateway.listar_perguntas(
        {
            "request_id": request_id,
            "periodo_dias": 7,
            "resultado": "sem_resultados",
            "status": "timeout",
        }
    )
    assert result["total"] == 1


@pytest.mark.asyncio
async def test_owner_detail_sends_owner_id_only_in_internal_header() -> None:
    request_id = "3d2f0f11-9a32-45f0-bbc3-222222222222"

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith(f"/{request_id}/detalhes-proprios")
        assert "user-9" not in str(request.url)
        assert request.headers["X-CineData-User-ID"] == "user-9"
        assert request.headers["X-CineData-Internal-Token"] == "secret"
        return httpx.Response(200, json={"request_id": request_id})

    gateway = GenAiGateway(
        "http://genai:8000/api/v1",
        SecretStr("secret"),
        transport=httpx.MockTransport(handler),
    )
    assert await gateway.obter_detalhe_proprio(request_id, "user-9") == {"request_id": request_id}


@pytest.mark.asyncio
async def test_signed_in_chat_uses_internal_route_and_trusted_owner_binding() -> None:
    request_id = "3d2f0f11-9a32-45f0-bbc3-333333333333"

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/internal/questions")
        assert request.headers["X-CineData-User-ID"] == "user-3"
        assert request.headers["X-CineData-Internal-Token"] == "secret"
        assert json.loads(request.content)["question"] == "Quantos filmes?"
        return httpx.Response(
            200,
            headers={"X-Request-ID": request_id},
            json={"metadata": {"request_id": request_id}},
        )

    gateway = GenAiGateway(
        "http://genai:8000/api/v1",
        SecretStr("secret"),
        transport=httpx.MockTransport(handler),
    )
    response = await gateway.perguntar({"question": "Quantos filmes?"}, "user-3")
    assert response.status_code == 200
    assert response.headers["X-Request-ID"] == request_id
    assert json.loads(response.body)["metadata"]["request_id"] == request_id


@pytest.mark.asyncio
async def test_tokenless_chat_falls_back_to_public_route_without_detail_binding() -> None:
    request_id = "3d2f0f11-9a32-45f0-bbc3-444444444444"

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/questions")
        assert "X-CineData-User-ID" not in request.headers
        return httpx.Response(
            200,
            headers={"X-Request-ID": request_id},
            json={"metadata": {"request_id": request_id, "source": "gold"}},
        )

    gateway = GenAiGateway(
        "http://genai:8000/api/v1",
        None,
        transport=httpx.MockTransport(handler),
    )
    response = await gateway.perguntar({"question": "Pergunta"}, "user-3")
    assert response.status_code == 200
    assert response.headers["X-Request-ID"] == request_id
    assert json.loads(response.body) == {"metadata": {"source": "gold"}}


@pytest.mark.asyncio
async def test_unconfigured_internal_reads_fail_closed() -> None:
    gateway = GenAiGateway("http://genai:8000/api/v1", None)
    with pytest.raises(GenAiServiceUnavailableError):
        await gateway.obter_resumo(7)
