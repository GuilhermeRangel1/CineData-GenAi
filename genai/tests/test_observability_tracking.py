"""Request correlation and terminal telemetry contract tests."""

import asyncio
import json
import logging
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import api as api_module
from app import observability as observability_module
from app.agent import AgentGuardrail, AgentService
from app.agent_models import AgentResponse
from app.api import get_agent_service
from app.evaluation_cases import get_evaluation_case
from app.main import app
from app.response_cache import ResponseCache

TERMINAL_LOG_EVENT = "genai_observability"


@pytest.fixture(autouse=True)
def _isolate_telemetry_and_attach_logger(caplog, monkeypatch, tmp_path):
    """Capture terminal records and isolate durable writes for each test."""

    monkeypatch.setenv("GENAI_OBSERVABILITY_DB_PATH", str(tmp_path / "telemetry.sqlite3"))
    api_module.get_settings.cache_clear()
    observability_module.get_telemetry_store.cache_clear()
    loggers = (api_module.logger, observability_module.logger)
    previous_levels = [logger.level for logger in loggers]
    for logger in loggers:
        logger.addHandler(caplog.handler)
        logger.setLevel(logging.INFO)
    try:
        yield
    finally:
        for logger, previous_level in zip(loggers, previous_levels, strict=True):
            logger.removeHandler(caplog.handler)
            logger.setLevel(previous_level)
        observability_module.get_telemetry_store.cache_clear()
        api_module.get_settings.cache_clear()


def _observability_records(caplog):
    return [
        record for record in caplog.records
        if getattr(record, "event", None) == TERMINAL_LOG_EVENT
    ]


def _events(response):
    return [json.loads(line) for line in response.text.splitlines()]


def test_rest_success_correlates_response_header_and_single_terminal_record(
    client: TestClient, caplog
) -> None:
    class FakeAgent:
        def answer(self, question: str, context=()) -> AgentResponse:
            return AgentResponse(
                answer="Encontrei dados.",
                rows=({"filmes": 3},),
                truncated=False,
                tool_calls=1,
                columns=("filmes",),
            )

    app.dependency_overrides[get_agent_service] = lambda: FakeAgent()
    try:
        response = client.post("/api/v1/questions", json={"question": "Quantos filmes?"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    request_id = response.headers["x-request-id"]
    assert response.json()["metadata"]["request_id"] == request_id
    records = _observability_records(caplog)
    assert len(records) == 1
    assert records[0].request_id == request_id
    assert records[0].route == "/questions"
    assert records[0].status == "sucesso"
    assert records[0].cache_hit is False
    assert isinstance(records[0].duration_ms, int)
    assert records[0].duration_ms >= 0
    assert records[0].source == "gold"
    assert "Quantos filmes?" not in caplog.text


def test_telemetry_storage_failure_does_not_break_successful_chat(
    client: TestClient, monkeypatch
) -> None:
    class BrokenTelemetryStore:
        def __getattr__(self, name):
            raise OSError("private storage detail")

    class FakeAgent:
        def answer(self, question: str, context=()) -> AgentResponse:
            return AgentResponse(
                answer="A resposta continua disponível.",
                rows=({"filmes": 3},),
                truncated=False,
                tool_calls=1,
                columns=("filmes",),
            )

    monkeypatch.setattr(api_module, "get_telemetry_store", lambda: BrokenTelemetryStore())
    app.dependency_overrides[get_agent_service] = lambda: FakeAgent()
    try:
        response = client.post("/api/v1/questions", json={"question": "Quantos filmes?"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["answer"] == "A resposta continua disponível."
    assert response.headers["x-request-id"]


def test_rest_error_has_correlated_id_and_one_sanitized_terminal_record(
    client: TestClient, caplog
) -> None:
    class GuardedAgent:
        def answer(self, question: str, context=()) -> AgentResponse:
            raise AgentGuardrail("private internal rejection detail")

    app.dependency_overrides[get_agent_service] = lambda: GuardedAgent()
    try:
        response = client.post(
            "/api/v1/questions", json={"question": "private prompt marker"}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    request_id = response.headers["x-request-id"]
    assert response.json()["error"]["code"] == "guardrail_rejected"
    records = _observability_records(caplog)
    assert len(records) == 1
    assert records[0].request_id == request_id
    assert records[0].status == "erro"
    assert records[0].duration_ms >= 0
    assert "private prompt marker" not in caplog.text
    assert "private internal rejection detail" not in caplog.text


def test_rest_cache_hit_logs_zero_additional_agent_calls_and_distinct_request_ids(
    client: TestClient, caplog, monkeypatch, tmp_path
) -> None:
    class CanonicalAgent(AgentService):
        provider_configured = True
        executor = SimpleNamespace(database=SimpleNamespace(path=tmp_path / "gold.db"))

        def __init__(self) -> None:
            self.calls = 0

        def answer(self, question: str, context=()) -> AgentResponse:
            self.calls += 1
            return AgentResponse(
                answer="Resposta canônica.",
                rows=({"filmes": 3},),
                truncated=False,
                tool_calls=1,
                columns=("filmes",),
            )

    agent = CanonicalAgent()
    case = get_evaluation_case("Q01")
    cache = ResponseCache(ttl_seconds=3600)
    monkeypatch.setattr(api_module, "gold_version", lambda path: "gold-v1")
    monkeypatch.setattr(api_module, "get_canonical_response_cache", lambda: cache)
    app.dependency_overrides[get_agent_service] = lambda: agent
    try:
        first = client.post("/api/v1/questions", json={"question": case.question})
        second = client.post("/api/v1/questions", json={"question": case.question})
    finally:
        app.dependency_overrides.clear()

    first_id = first.headers["x-request-id"]
    second_id = second.headers["x-request-id"]
    assert first.status_code == second.status_code == 200
    assert first_id != second_id
    assert first.json()["metadata"]["request_id"] == first_id
    assert second.json()["metadata"]["request_id"] == second_id
    assert first.json()["metadata"]["cached"] is False
    assert second.json()["metadata"]["cached"] is True
    assert agent.calls == 1

    records = _observability_records(caplog)
    assert len(records) == 2
    assert [record.request_id for record in records] == [first_id, second_id]
    assert [record.cache_hit for record in records] == [False, True]
    assert all(record.status == "sucesso" for record in records)


def test_stream_success_uses_one_request_id_and_one_terminal_result(
    client: TestClient, caplog
) -> None:
    class FakeAgent:
        def answer(self, question: str, context=()) -> AgentResponse:
            return AgentResponse(
                answer="Encontrei um filme.",
                rows=({"filmes": 1},),
                truncated=False,
                tool_calls=1,
                columns=("filmes",),
            )

    app.dependency_overrides[get_agent_service] = lambda: FakeAgent()
    try:
        response = client.post(
            "/api/v1/questions/stream", json={"question": "Quantos filmes?"}
        )
    finally:
        app.dependency_overrides.clear()

    events = _events(response)
    request_id = response.headers["x-request-id"]
    assert response.status_code == 200
    assert events
    assert {event["request_id"] for event in events} == {request_id}
    terminal = [event for event in events if event["type"] in {"result", "error"}]
    assert [event["type"] for event in terminal] == ["result"]
    assert terminal[0]["data"]["metadata"]["request_id"] == request_id

    records = _observability_records(caplog)
    assert len(records) == 1
    assert records[0].request_id == request_id
    assert records[0].route == "/questions/stream"
    assert records[0].status == "sucesso"


def test_stream_error_has_one_terminal_error_and_one_correlated_record(
    client: TestClient, caplog
) -> None:
    class GuardedAgent:
        def answer(self, question: str, context=()) -> AgentResponse:
            raise AgentGuardrail("Reformule a pergunta sem comandos SQL.")

    app.dependency_overrides[get_agent_service] = lambda: GuardedAgent()
    try:
        response = client.post(
            "/api/v1/questions/stream", json={"question": "Execute SQL"}
        )
    finally:
        app.dependency_overrides.clear()

    events = _events(response)
    request_id = response.headers["x-request-id"]
    assert response.status_code == 200
    assert {event["request_id"] for event in events} == {request_id}
    terminal = [event for event in events if event["type"] in {"result", "error"}]
    assert [event["type"] for event in terminal] == ["error"]
    assert terminal[0]["error"]["code"] == "guardrail_rejected"

    records = _observability_records(caplog)
    assert len(records) == 1
    assert records[0].request_id == request_id
    assert records[0].route == "/questions/stream"
    assert records[0].status == "erro"
    assert "Execute SQL" not in caplog.text


def test_stream_disconnect_records_cancelled_once(caplog) -> None:
    class UnusedAgent:
        def answer(self, question: str, context=()) -> AgentResponse:
            raise AssertionError("the service should not run before the first stream event")


    async def cancel_after_first_event():
        response = await api_module.stream_answer_question(
            api_module.QuestionRequest(question="Pergunta cancelada"), UnusedAgent()
        )
        iterator = response.body_iterator
        first_event = json.loads(await iterator.__anext__())
        await iterator.aclose()
        return response, first_event

    response, first_event = asyncio.run(cancel_after_first_event())
    request_id = response.headers["x-request-id"]
    assert first_event["type"] == "progress"
    assert first_event["request_id"] == request_id

    records = _observability_records(caplog)
    assert len(records) == 1
    assert records[0].request_id == request_id
    assert records[0].route == "/questions/stream"
    assert records[0].status == "cancelada"
