"""Durable storage, aggregation, redaction and owner isolation tests."""

from datetime import UTC, datetime, timedelta

from app.observability import QuestionTrace, TelemetryStore, sanitize_sql


def _period() -> tuple[str, str]:
    today = datetime.now(UTC).date()
    start = datetime.combine(today - timedelta(days=6), datetime.min.time(), UTC).isoformat(
        timespec="milliseconds"
    )
    end = datetime.combine(today + timedelta(days=1), datetime.min.time(), UTC).isoformat(
        timespec="milliseconds"
    )
    return start, end


def test_precision_counts_only_recorded_reference_checks(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "telemetry.sqlite3")
    for request_id, outcome in (("match", "sucesso"), ("mismatch", "erro"), ("other", None)):
        trace = QuestionTrace(request_id=request_id, route="/questions", store=store)
        if outcome:
            trace.record_stage("validacao_referencia", 0.01, outcome)
        trace.finish("sucesso")

    start, end = _period()
    metrics = store.summary(start=start, end=end, period_days=7)["metricas"]
    assert metrics["precisao"] == {"quantidade": 1, "taxa": 0.5, "base": 2}
    assert metrics["sucessos"]["taxa"] == 1


def test_final_success_with_model_timeout_is_not_a_clean_answer(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "telemetry.sqlite3")
    for request_id, failed in (("clean", False), ("recovered", True)):
        trace = QuestionTrace(request_id=request_id, route="/questions", store=store)
        if failed:
            trace.record_attempt(
                provider="openrouter", model="example", duration_seconds=0.01, status="timeout"
            )
            trace.record_attempt(
                provider="groq", model="backup", duration_seconds=0.01, status="sucesso"
            )
        trace.finish("sucesso")

    start, end = _period()
    metrics = store.summary(start=start, end=end, period_days=7)["metricas"]
    assert metrics["sem_falhas"] == {"quantidade": 1, "taxa": 0.5, "base": 2}
    total, items = store.list_requests(
        start=start, end=end, route=None, provider=None, model=None,
        status="concluida_com_falhas", page=1, page_size=5, attempt_status="timeout",
    )
    assert total == 1
    assert items[0]["request_id"] == "recovered"
    assert items[0]["status_chamadas"] == {"timeout": 1, "sucesso": 1}
    mismatched_total, _ = store.list_requests(
        start=start, end=end, route=None, provider="groq", model="backup",
        status=None, page=1, page_size=5, attempt_status="timeout",
    )
    assert mismatched_total == 0


def test_trace_persists_safe_sql_stages_attempts_and_owner_only_fields(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "telemetry.sqlite3", retention_days=90)
    trace = QuestionTrace(
        request_id="trace-safe-sql",
        route="/questions",
        store=store,
        owner_user_id="user-1",
        pricing_json=('{"groq/model-a":{"input_usd_per_million":2,"output_usd_per_million":3}}'),
    )
    trace.record_stage("geracao_sql", 0.025)
    trace.record_attempt(
        provider="groq",
        model="model-a",
        duration_seconds=0.125,
        status="sucesso",
        input_tokens=100,
        output_tokens=20,
    )
    trace.record_generated_sql(
        "SELECT titulo FROM dim_movie WHERE titulo = 'private title' -- private"
    )
    trace.record_executed_sql("SELECT titulo FROM dim_movie WHERE ano = 2024", row_count=1)
    trace.set_response(
        source="gold",
        query_id="Q01",
        filters={"metric": "films", "period": "2024"},
    )
    trace.finish("sucesso")

    detail = store.get_detail("trace-safe-sql")
    assert detail is not None
    assert detail["etapas"] == [{"nome": "geracao_sql", "duracao_ms": 25, "status": "sucesso"}]
    assert detail["sql_gerado"] == "SELECT titulo FROM dim_movie WHERE titulo = ?"
    assert "private" not in detail["sql_gerado"]
    assert detail["sql_executado"] == "SELECT titulo FROM dim_movie WHERE ano = ?"
    assert detail["tentativas"][0]["custo_estimado"] == 0.00026
    assert "provedor" not in store.get_owner_detail("trace-safe-sql", "user-1")
    assert store.get_owner_detail("trace-safe-sql", "user-2") is None

    start, end = _period()
    summary = store.summary(start=start, end=end, period_days=7)
    assert summary["metricas"]["perguntas"] == 1
    assert summary["metricas"]["chamadas_modelo"] == 1
    assert summary["metricas"]["custo_estimado"] == {
        "valor": 0.00026,
        "moeda": "USD",
        "tentativas_com_custo": 1,
        "tentativas_total": 1,
    }
    total, history = store.list_requests(
        start=start,
        end=end,
        route=None,
        provider="groq",
        model="model-a",
        status="sucesso",
        page=1,
        page_size=25,
    )
    assert total == 1
    assert history[0]["request_id"] == "trace-safe-sql"


def test_no_provider_calls_are_zero_cost_and_unknown_price_has_no_estimate(tmp_path) -> None:
    store = TelemetryStore(tmp_path / "telemetry.sqlite3")
    trace = QuestionTrace(request_id="trace-no-call", route="/questions", store=store)
    trace.set_response(source="platform", query_id=None, filters={})
    trace.finish("sucesso")

    start, end = _period()
    summary = store.summary(start=start, end=end, period_days=7)
    assert summary["metricas"]["custo_estimado"] == {
        "valor": 0.0,
        "moeda": "USD",
        "tentativas_com_custo": 0,
        "tentativas_total": 0,
    }
    history = store.list_requests(
        start=start,
        end=end,
        route=None,
        provider=None,
        model=None,
        status=None,
        page=1,
        page_size=25,
    )[1]
    assert history[0]["custo_estimado"] == 0.0
    assert history[0]["moeda"] == "USD"


def test_sql_sanitizer_rejects_non_queries_and_malformed_pricing_is_nonfatal(tmp_path) -> None:
    assert sanitize_sql("DROP TABLE private_customer_data") is None

    store = TelemetryStore(tmp_path / "telemetry.sqlite3")
    trace = QuestionTrace(
        request_id="trace-invalid-pricing",
        route="/questions",
        store=store,
        pricing_json='["malformed shape"]',
    )
    trace.record_attempt(
        provider="groq",
        model="model-a",
        duration_seconds=0.01,
        status="sucesso",
        input_tokens=10,
        output_tokens=5,
    )
    trace.finish("sucesso")

    detail = store.get_detail("trace-invalid-pricing")
    assert detail is not None
    assert detail["tentativas"][0]["custo_estimado"] is None
