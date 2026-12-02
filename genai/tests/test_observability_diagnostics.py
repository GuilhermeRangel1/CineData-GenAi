"""Additional administrative diagnostic telemetry contract tests."""

from datetime import UTC, datetime, timedelta
from time import perf_counter
from uuid import uuid4

from app.observability import QuestionTrace, TelemetryStore, _timestamp


def _window(days: int = 7) -> tuple[str, str]:
    today = datetime.now(UTC).date()
    start = datetime.combine(today - timedelta(days=days - 1), datetime.min.time(), UTC)
    end = datetime.combine(today + timedelta(days=1), datetime.min.time(), UTC)
    return _timestamp(start), _timestamp(end)


def _trace(store, *, status="sucesso", recovered=False, started_at=None):
    trace = QuestionTrace(
        request_id=str(uuid4()),
        route="/questions/stream",
        store=store,
        started_at=started_at or datetime.now(UTC),
        started_perf=perf_counter(),
    )
    trace.mark_first_progress()
    trace.first_progress_ms = 18
    trace.final_response_ms = 240
    trace.set_response(
        source="gold",
        query_id="Q01",
        filters={},
        outcome="com_dados",
        recovered=recovered,
    )
    if recovered:
        trace.record_attempt(
            provider="groq",
            model="model-a",
            duration_seconds=0.04,
            status="erro",
            error_code="rate_limited",
        )
    trace.record_attempt(
        provider="openrouter",
        model="model-b",
        duration_seconds=0.08,
        status="sucesso",
        input_tokens=20,
        output_tokens=10,
    )
    trace.finish(status)
    return trace


def test_summary_distinguishes_terminal_outcomes_recovery_and_latency(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "diagnostics.sqlite3")
    clean = _trace(store)
    recovered = _trace(store, recovered=True)

    no_response = QuestionTrace(
        request_id=str(uuid4()), route="/questions", store=store
    )
    no_response.record_error("query_timeout")
    no_response.outcome = "nao_registrado"
    no_response.mark_final_response()
    no_response.finish("timeout")

    cancelled = QuestionTrace(request_id=str(uuid4()), route="/questions/stream", store=store)
    cancelled.finish("cancelada")

    start, end = _window()
    summary = store.summary(start=start, end=end, period_days=7)
    metrics = summary["metricas"]
    assert metrics["desfechos"]["concluidas_sem_falhas"]["quantidade"] == 1
    assert metrics["desfechos"]["concluidas_com_falhas"]["quantidade"] == 1
    assert metrics["desfechos"]["sem_resposta"]["quantidade"] == 1
    assert metrics["desfechos"]["canceladas"]["quantidade"] == 1
    assert metrics["falhas"]["quantidade"] == 1
    assert metrics["concordancia_referencia"]["recuperadas"] == 1
    assert metrics["latencia_usuario"]["primeiro_progresso"]["p50_ms"] == 18
    assert metrics["latencia_usuario"]["resposta_final"]["p95_ms"] == 240
    assert summary["comparacao_periodo_anterior"]["periodo_dias"] == 7
    assert clean.request_id != recovered.request_id


def test_request_id_lookup_ignores_period_filters_and_returns_stale_pending(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "diagnostics.sqlite3")
    request_id = str(uuid4())
    pending = QuestionTrace(
        request_id=request_id,
        route="/questions/stream",
        store=store,
        started_at=datetime.now(UTC) - timedelta(seconds=90),
    )
    total, history = store.list_requests(
        start="1970-01-01T00:00:00.000+00:00",
        end="1970-01-02T00:00:00.000+00:00",
        route="/questions",
        provider="missing",
        model="missing",
        status="timeout",
        cache_hit=True,
        attempt_status="falha",
        outcome="sem_resultados",
        request_id=request_id,
        page=1,
        page_size=25,
    )

    assert total == 1
    assert history[0]["request_id"] == request_id
    assert history[0]["status"] == "em_andamento"
    assert history[0]["em_andamento"] is True
    assert history[0]["pendente_atrasada"] is True
    detail = store.get_detail(request_id)
    assert detail is not None
    assert detail["pendente_atrasada"] is True
    missing_total, missing = store.list_requests(
        start="1970-01-01T00:00:00.000+00:00",
        end="1970-01-02T00:00:00.000+00:00",
        route=None,
        provider=None,
        model=None,
        status=None,
        page=1,
        page_size=25,
        request_id=str(uuid4()),
    )
    assert (missing_total, missing) == (0, [])
    assert pending._finished is False


def test_legacy_success_derives_recovery_from_failed_attempt(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "legacy.sqlite3")
    trace = _trace(store, recovered=True)
    with store._connect() as connection:
        connection.execute(
            "UPDATE genai_requests SET error_code=NULL, failed_stage=NULL, "
            "failed_provider=NULL, recovered=0 WHERE request_id=?",
            (trace.request_id,),
        )
    start, end = _window()
    total, rows = store.list_requests(
        start=start,
        end=end,
        route=None,
        provider=None,
        model=None,
        status=None,
        page=1,
        page_size=25,
        request_id=trace.request_id,
    )
    assert total == 1
    assert rows[0]["recuperada"] is True
    assert rows[0]["provedor_falho"] == "groq"
    assert rows[0]["causa"] == "rate_limited"
    detail = store.get_detail(trace.request_id)
    assert detail is not None
    assert detail["recuperada"] is True
    assert detail["provedor_falho"] == "groq"


def test_paid_comparison_and_retroactive_reference_use_dashboard_basis(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "diagnostics.sqlite3")
    trace = _trace(store)
    trace.record_stage("validacao_referencia_retroativa", 0)
    trace.record_attempt(
        provider="groq",
        model="openai/gpt-oss-20b",
        duration_seconds=0.1,
        status="sucesso",
        input_tokens=1000,
        output_tokens=100,
    )
    start, end = _window()
    summary = store.summary(start=start, end=end, period_days=7)
    assert summary["metricas"]["concordancia_referencia"]["base"] == 1
    comparison = summary["comparacao_periodo_anterior"]["metricas"]["custo_estimado"]
    assert comparison["atual"] == sum(d["referencia_paga"] or 0 for d in summary["evolucao"])
    assert comparison["atual"] > 0
    assert comparison["anterior"] is None


def test_history_reference_filters_use_latest_check_per_question(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "audit.sqlite3")
    matched, diverged, unchecked = (_trace(store) for _ in range(3))
    matched.record_stage("validacao_referencia", 0, "erro")
    matched.record_stage("validacao_referencia_retroativa", 0, "sucesso")
    diverged.record_stage("validacao_referencia", 0, "erro")
    start, end = _window()
    for verification, expected in (
        ("avaliada", {matched.request_id, diverged.request_id}),
        ("divergente", {diverged.request_id}),
        ("sem_avaliacao", {unchecked.request_id}),
    ):
        total, items = store.list_requests(
            start=start, end=end, route=None, provider=None, model=None, status=None,
            page=1, page_size=5, verification=verification,
        )
        assert total == len(expected)
        assert {item["request_id"] for item in items} == expected
