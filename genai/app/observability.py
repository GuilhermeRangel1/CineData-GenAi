"""Durable, privacy-conscious telemetry for GenAI question requests."""

import json
import logging
import math
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from contextvars import ContextVar, Token
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Any, Literal

import sqlglot
from psycopg import Connection
from psycopg.rows import dict_row
from sqlglot import exp

from app.evaluation_cases import MANDATORY_EVALUATIONS

logger = logging.getLogger(__name__)
_reference_questions = {case.query_id: case.question for case in MANDATORY_EVALUATIONS}
_active_trace: ContextVar["QuestionTrace | None"] = ContextVar("genai_question_trace", default=None)
_fallback_attempt: ContextVar[bool] = ContextVar("genai_fallback_attempt", default=False)


def _now() -> datetime:
    return datetime.now(UTC)


def _timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds")


def provider_error_code(error: Exception) -> str:
    """Map provider exceptions to a small safe code set; never persist messages."""

    response = getattr(error, "response", None)
    status = (
        getattr(error, "status_code", None)
        or getattr(response, "status_code", None)
        or getattr(error, "code", None)
    )
    try:
        status = int(status)
    except (TypeError, ValueError):
        status = None
    name = type(error).__name__.lower()
    if status == 429:
        return "rate_limited"
    if status in {401, 403}:
        return "provider_auth"
    if status in {408, 504} or "timeout" in name:
        return "provider_timeout"
    if status is not None and status >= 500:
        return "provider_unavailable"
    return "provider_error"


def sanitize_sql(sql: str | None) -> str | None:
    """Store displayable SQL while removing all literal values from telemetry."""

    if not sql or len(sql) > 100_000:
        return None
    try:
        parsed = sqlglot.parse_one(sql, read="sqlite")
        if not isinstance(parsed, exp.Query):
            return None
        for node in parsed.walk():
            node.comments = None
            if isinstance(node, exp.Literal):
                node.replace(exp.Placeholder())
        safe_sql = parsed.sql(dialect="sqlite")
    except (sqlglot.errors.ParseError, ValueError):
        return None
    return safe_sql[:20_000]


def _pricing_value(
    provider: str,
    model: str,
    input_tokens: int | None,
    output_tokens: int | None,
    pricing_json: str,
) -> float | None:
    if input_tokens is None or output_tokens is None:
        return None
    try:
        pricing = json.loads(pricing_json)
        if not isinstance(pricing, dict):
            return None
        rate = pricing.get(f"{provider}/{model}")
        if not isinstance(rate, dict):
            return None
        if isinstance(rate.get("input_usd_per_million"), bool) or isinstance(
            rate.get("output_usd_per_million"), bool
        ):
            return None
        input_rate = float(rate["input_usd_per_million"])
        output_rate = float(rate["output_usd_per_million"])
        if not all(math.isfinite(item) and item >= 0 for item in (input_rate, output_rate)):
            return None
    except (TypeError, ValueError, KeyError, OverflowError, AttributeError):
        return None
    cost = (input_tokens * input_rate + output_tokens * output_rate) / 1_000_000
    return round(cost, 10) if math.isfinite(cost) else None


_PAID_REFERENCE_RATES = {
    ("gemini", "gemini-3.5-flash-lite"): (0.30, 2.50),
    ("groq", "openai/gpt-oss-20b"): (0.075, 0.30),
    ("openrouter", "nvidia/nemotron-3.5-lightning:free"): (0.065, 0.18),
}


def _paid_reference(attempt: sqlite3.Row) -> float | None:
    rates = _PAID_REFERENCE_RATES.get((attempt["provider"], attempt["model"]))
    input_tokens, output_tokens = attempt["input_tokens"], attempt["output_tokens"]
    if rates is None or input_tokens is None or output_tokens is None:
        return None
    return (input_tokens * rates[0] + output_tokens * rates[1]) / 1_000_000


def _reference_summary(attempts: list[sqlite3.Row]) -> dict[str, Any]:
    values = [amount for attempt in attempts if (amount := _paid_reference(attempt)) is not None]
    return {
        "referencia_paga": round(sum(values), 10) if values else (None if attempts else 0.0),
        "chamadas_com_referencia": len(values),
    }


class PostgresTelemetryConnection:
    def __init__(self, connection: Connection) -> None:
        self.connection = connection

    def execute(self, query: str, parameters=()):
        return self.connection.execute(query.replace("?", "%s"), parameters)

    def executescript(self, script: str) -> None:
        self.connection.execute("SELECT pg_advisory_xact_lock(625267912)")
        for statement in script.split(";"):
            statement = statement.strip()
            if not statement or statement.startswith("PRAGMA"):
                continue
            self.connection.execute(
                statement.replace("id INTEGER PRIMARY KEY", "id BIGSERIAL PRIMARY KEY")
                .replace("estimated_cost_usd REAL", "estimated_cost_usd DOUBLE PRECISION")
            )
        self.connection.commit()


class TelemetryStore:
    """SQLite store isolated from Gold; each write is short and independently durable."""

    def __init__(
        self, path: Path, retention_days: int = 90, postgres_url: str | None = None
    ) -> None:
        self.path = path
        self.retention_days = retention_days
        self.postgres_url = postgres_url
        self._schema_lock = Lock()
        self._schema_ready = False

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        if self.postgres_url:
            with Connection.connect(
                self.postgres_url, connect_timeout=5, row_factory=dict_row,
                prepare_threshold=None,
            ) as connection:
                yield PostgresTelemetryConnection(connection)
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA busy_timeout = 1000")
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def _ensure_schema(self, connection: sqlite3.Connection) -> None:
        if self._schema_ready:
            return
        with self._schema_lock:
            if self._schema_ready:
                return
            connection.executescript(
                """
                PRAGMA journal_mode = WAL;
                CREATE TABLE IF NOT EXISTS genai_requests (
                    request_id TEXT PRIMARY KEY,
                    owner_user_id TEXT,
                    started_at TEXT NOT NULL,
                    finished_at TEXT,
                    route TEXT NOT NULL,
                    status TEXT NOT NULL,
                    duration_ms INTEGER,
                    cache_hit INTEGER NOT NULL DEFAULT 0,
                    source TEXT,
                    query_id TEXT,
                    filters_json TEXT,
                    sql_generated TEXT,
                    sql_executed TEXT,
                    row_count INTEGER,
                    outcome TEXT,
                    error_code TEXT,
                    failed_stage TEXT,
                    failed_provider TEXT,
                    first_progress_ms INTEGER,
                    final_response_ms INTEGER,
                    recovered INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS ix_genai_requests_started
                    ON genai_requests(started_at DESC);
                CREATE INDEX IF NOT EXISTS ix_genai_requests_owner_started
                    ON genai_requests(owner_user_id, started_at DESC);
                CREATE TABLE IF NOT EXISTS genai_stages (
                    id INTEGER PRIMARY KEY,
                    request_id TEXT NOT NULL REFERENCES genai_requests(request_id)
                        ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    duration_ms INTEGER NOT NULL,
                    status TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ix_genai_stages_request
                    ON genai_stages(request_id, id);
                CREATE TABLE IF NOT EXISTS genai_attempts (
                    id INTEGER PRIMARY KEY,
                    request_id TEXT NOT NULL REFERENCES genai_requests(request_id)
                        ON DELETE CASCADE,
                    provider TEXT NOT NULL,
                    model TEXT NOT NULL,
                    duration_ms INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    input_tokens INTEGER,
                    output_tokens INTEGER,
                    estimated_cost_usd REAL,
                    error_code TEXT,
                    fallback INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS ix_genai_attempts_request
                    ON genai_attempts(request_id, id);
                CREATE INDEX IF NOT EXISTS ix_genai_attempts_provider_model
                    ON genai_attempts(provider, model);
                CREATE TABLE IF NOT EXISTS genai_daily_usage (
                    day TEXT PRIMARY KEY,
                    question_count INTEGER NOT NULL
                );
                """
            )
            if self.postgres_url:
                self._schema_ready = True
                return
            columns = {
                row["name"] for row in connection.execute("PRAGMA table_info(genai_requests)")
            }
            migrations = {
                "outcome": "TEXT",
                "error_code": "TEXT",
                "failed_stage": "TEXT",
                "failed_provider": "TEXT",
                "first_progress_ms": "INTEGER",
                "final_response_ms": "INTEGER",
                "recovered": "INTEGER NOT NULL DEFAULT 0",
            }
            for name, declaration in migrations.items():
                if name not in columns:
                    connection.execute(
                        f"ALTER TABLE genai_requests ADD COLUMN {name} {declaration}"
                    )
            self._schema_ready = True

    def _write(self, operation) -> None:
        with self._connect() as connection:
            self._ensure_schema(connection)
            operation(connection)

    def reserve_daily_question(self, limit: int) -> bool:
        day = _now().date().isoformat()
        with self._connect() as connection:
            self._ensure_schema(connection)
            row = connection.execute(
                """INSERT INTO genai_daily_usage(day, question_count) VALUES (?, 1)
                   ON CONFLICT(day) DO UPDATE
                   SET question_count = genai_daily_usage.question_count + 1
                   WHERE genai_daily_usage.question_count < ?
                   RETURNING question_count""",
                (day, limit),
            ).fetchone()
            return row is not None

    def start(self, trace: "QuestionTrace") -> None:
        def operation(connection: sqlite3.Connection) -> None:
            connection.execute(
                """INSERT INTO genai_requests
                   (request_id, owner_user_id, started_at, route, status)
                   VALUES (?, ?, ?, ?, 'in_progress')""",
                (trace.request_id, trace.owner_user_id, _timestamp(trace.started_at), trace.route),
            )
            cutoff = _timestamp(_now() - timedelta(days=self.retention_days))
            connection.execute("DELETE FROM genai_requests WHERE started_at < ?", (cutoff,))

        self._write(operation)

    def add_stage(self, request_id: str, name: str, duration_ms: int, status: str) -> None:
        self._write(
            lambda connection: connection.execute(
                "INSERT INTO genai_stages(request_id,name,duration_ms,status) VALUES (?,?,?,?)",
                (request_id, name, duration_ms, status),
            )
        )

    def add_attempt(self, request_id: str, attempt: dict[str, Any]) -> None:
        self._write(
            lambda connection: connection.execute(
                """INSERT INTO genai_attempts
               (request_id,provider,model,duration_ms,status,input_tokens,output_tokens,
                estimated_cost_usd,error_code,fallback)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (
                    request_id,
                    attempt["provider"],
                    attempt["model"],
                    attempt["duration_ms"],
                    attempt["status"],
                    attempt["input_tokens"],
                    attempt["output_tokens"],
                    attempt["estimated_cost_usd"],
                    attempt["error_code"],
                    int(attempt["fallback"]),
                ),
            )
        )

    def update_query(
        self,
        request_id: str,
        *,
        generated: str | None = None,
        executed: str | None = None,
        row_count: int | None = None,
    ) -> None:
        values: list[Any] = []
        assignments: list[str] = []
        if generated is not None:
            assignments.append("sql_generated = ?")
            values.append(sanitize_sql(generated))
        if executed is not None:
            assignments.append("sql_executed = ?")
            values.append(sanitize_sql(executed))
        if row_count is not None:
            assignments.append("row_count = ?")
            values.append(row_count)
        if not assignments:
            return
        values.append(request_id)
        self._write(
            lambda connection: connection.execute(
                f"UPDATE genai_requests SET {', '.join(assignments)} WHERE request_id = ?", values
            )
        )

    def finish(self, trace: "QuestionTrace", status: str, duration_ms: int) -> None:
        filters_json = json.dumps(trace.filters, ensure_ascii=False, separators=(",", ":"))
        self._write(
            lambda connection: connection.execute(
                """UPDATE genai_requests SET finished_at=?, status=?, duration_ms=?, cache_hit=?,
               source=?, query_id=?, filters_json=?, outcome=?, error_code=?, failed_stage=?,
               failed_provider=?, first_progress_ms=?, final_response_ms=?, recovered=?
               WHERE request_id=?""",
                (
                    _timestamp(_now()),
                    status,
                    duration_ms,
                    int(trace.cache_hit),
                    trace.source,
                    trace.query_id,
                    filters_json,
                    trace.outcome,
                    trace.error_code,
                    trace.failed_stage,
                    trace.failed_provider,
                    trace.first_progress_ms,
                    trace.final_response_ms,
                    int(trace.recovered),
                    trace.request_id,
                ),
            )
        )

    @staticmethod
    def _request_item(row: sqlite3.Row, attempts: list[sqlite3.Row]) -> dict[str, Any]:
        attempt_count = row["attempt_n"]
        cost_count = row["cost_n"]
        is_pending = row["status"] == "in_progress"
        pending_too_long = is_pending and (
            _now() - datetime.fromisoformat(row["started_at"])
        ).total_seconds() > 30
        attempt_status_counts: dict[str, int] = {}
        for attempt in attempts:
            status = attempt["status"]
            attempt_status_counts[status] = attempt_status_counts.get(status, 0) + 1
        failed_attempts = [attempt for attempt in attempts if attempt["status"] != "sucesso"]
        latest_failure = failed_attempts[-1] if failed_attempts else None
        error_code = row["error_code"] or (
            latest_failure["error_code"] if latest_failure else None
        )
        if error_code is None and row["status"] == "timeout":
            error_code = "query_timeout"
        elif error_code is None and row["status"] == "erro":
            error_code = "internal_error"
        failed_stage = row["failed_stage"] or (
            "provedor" if latest_failure else "execucao_gold" if row["status"] == "timeout"
            else "agente" if row["status"] == "erro" else None
        )
        return {
            "request_id": row["request_id"],
            "iniciada_em": row["started_at"],
            "rota": row["route"],
            "status": "em_andamento" if is_pending else row["status"],
            "duracao_ms": row["duration_ms"],
            "cache_hit": bool(row["cache_hit"]),
            "chamadas_modelo": attempt_count,
            "tokens_entrada": row["input_total"] if attempt_count else 0,
            "tokens_saida": row["output_total"] if attempt_count else 0,
            "tentativas_com_tokens_entrada": row["input_n"],
            "tentativas_com_tokens_saida": row["output_n"],
            "custo_estimado": row["cost_usd"] if attempt_count else 0.0,
            "moeda": "USD" if cost_count or not attempt_count else None,
            "tentativas_com_custo": cost_count,
            "tentativas_total": attempt_count,
            "modelos": list(dict.fromkeys(attempt["model"] for attempt in attempts)),
            "falhas_modelo": attempt_count - attempt_status_counts.get("sucesso", 0),
            "status_chamadas": attempt_status_counts,
            "resultado": row["outcome"],
            "provedor_falho": row["failed_provider"] or (
                latest_failure["provider"] if latest_failure else None
            ),
            "causa": error_code,
            "etapa_falha": failed_stage,
            "recuperada": bool(
                row["recovered"] or (row["status"] == "sucesso" and failed_attempts)
            ),
            "em_andamento": is_pending,
            "pendente_atrasada": pending_too_long,
            **_reference_summary(attempts),
        }

    def list_requests(
        self,
        *,
        start: str,
        end: str,
        route: str | None,
        provider: str | None,
        model: str | None,
        status: str | None,
        page: int,
        page_size: int,
        cache_hit: bool | None = None,
        attempt_status: str | None = None,
        request_id: str | None = None,
        outcome: str | None = None,
        verification: str | None = None,
    ) -> tuple[int, list[dict[str, Any]]]:
        if request_id:
            route = provider = model = status = outcome = verification = None
            cache_hit = attempt_status = None
            where = ["q.request_id = ?"]
            args: list[Any] = [request_id]
        else:
            where = ["q.started_at >= ?", "q.started_at < ?", "q.status <> 'in_progress'"]
            args = [start, end]
        split_success = status in {"concluida_sem_falhas", "concluida_com_falhas"}
        if split_success:
            where.append("q.status = 'sucesso'")
            failure_exists = (
                "(q.recovered = 1 OR EXISTS (SELECT 1 FROM genai_attempts a "
                "WHERE a.request_id=q.request_id AND a.status <> 'sucesso')"
                ")"
            )
            where.append(
                failure_exists if status == "concluida_com_falhas" else f"NOT {failure_exists}"
            )
        elif status == "sem_resposta":
            where.append("q.status IN ('erro','timeout')")
        for column, value in (("q.route", route), ("q.status", None if split_success else status)):
            if status == "sem_resposta" and column == "q.status":
                value = None
            if value:
                where.append(f"{column} = ?")
                args.append(value)
        if cache_hit is not None:
            where.append("q.cache_hit = ?")
            args.append(int(cache_hit))
        if outcome:
            where.append("q.outcome = ?")
            args.append(outcome)
        if verification:
            latest_check = (
                "(SELECT s.status FROM genai_stages s WHERE s.request_id=q.request_id "
                "AND q.cache_hit=0 AND s.name IN "
                "('validacao_referencia', 'validacao_referencia_retroativa') "
                "ORDER BY s.id DESC LIMIT 1)"
            )
            if verification == "avaliada":
                where.append(f"{latest_check} IS NOT NULL")
            elif verification == "divergente":
                where.append(f"{latest_check} <> 'sucesso'")
            elif verification == "sem_avaliacao":
                where.append(f"{latest_check} IS NULL")
        if provider or model or attempt_status:
            attempt_filters = ["a.request_id=q.request_id"]
            if provider:
                attempt_filters.append("a.provider=?")
                args.append(provider)
            if model:
                attempt_filters.append("a.model=?")
                args.append(model)
            if attempt_status:
                if attempt_status == "falha":
                    attempt_filters.append("a.status IN ('erro','timeout')")
                else:
                    attempt_filters.append("a.status=?")
                    args.append(attempt_status)
            where.append(
                f"EXISTS (SELECT 1 FROM genai_attempts a WHERE {' AND '.join(attempt_filters)})"
            )
        clause = " AND ".join(where)
        offset = (page - 1) * page_size
        with self._connect() as connection:
            self._ensure_schema(connection)
            total = connection.execute(
                f"SELECT COUNT(*) AS total FROM genai_requests q WHERE {clause}", args
            ).fetchone()["total"]
            rows = connection.execute(
                f"""SELECT q.*,
                    (SELECT COUNT(*) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) attempt_n,
                    (SELECT COUNT(estimated_cost_usd) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) cost_n,
                    (SELECT SUM(estimated_cost_usd) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) cost_usd,
                    (SELECT SUM(input_tokens) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) input_total,
                    (SELECT SUM(output_tokens) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) output_total,
                    (SELECT COUNT(input_tokens) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) input_n,
                    (SELECT COUNT(output_tokens) FROM genai_attempts a
                     WHERE a.request_id=q.request_id) output_n
                    FROM genai_requests q WHERE {clause}
                    ORDER BY q.started_at DESC LIMIT ? OFFSET ?""",
                [*args, page_size, offset],
            ).fetchall()
            attempts_by_request: dict[str, list[sqlite3.Row]] = {}
            if rows:
                request_ids = [row["request_id"] for row in rows]
                placeholders = ",".join("?" for _ in request_ids)
                attempts = connection.execute(
                    f"""SELECT request_id, provider, model, input_tokens, output_tokens,
                        status, error_code FROM genai_attempts
                        WHERE request_id IN ({placeholders}) ORDER BY id""",
                    request_ids,
                )
                for attempt in attempts:
                    attempts_by_request.setdefault(attempt["request_id"], []).append(attempt)
        return int(total), [
            self._request_item(row, attempts_by_request.get(row["request_id"], [])) for row in rows
        ]

    def get_detail(
        self, request_id: str, *, owner_user_id: str | None = None
    ) -> dict[str, Any] | None:
        with self._connect() as connection:
            self._ensure_schema(connection)
            sql = "SELECT * FROM genai_requests WHERE request_id = ?"
            args: list[Any] = [request_id]
            if owner_user_id is not None:
                sql += " AND owner_user_id = ?"
                args.append(owner_user_id)
            row = connection.execute(sql, args).fetchone()
            if row is None:
                return None
            stages = connection.execute(
                "SELECT name,duration_ms,status FROM genai_stages WHERE request_id=? ORDER BY id",
                (request_id,),
            ).fetchall()
            attempts = connection.execute(
                """SELECT provider,model,duration_ms,status,input_tokens,output_tokens,
                   estimated_cost_usd, error_code, fallback
                   FROM genai_attempts WHERE request_id=? ORDER BY id""",
                (request_id,),
            ).fetchall()
        failed_attempts = [attempt for attempt in attempts if attempt["status"] != "sucesso"]
        latest_failure = failed_attempts[-1] if failed_attempts else None
        failed_stage_row = next(
            (stage for stage in reversed(stages) if stage["status"] in {"erro", "timeout"}),
            None,
        )
        cause = row["error_code"] or (
            latest_failure["error_code"] if latest_failure else None
        )
        if cause is None and row["status"] == "timeout":
            cause = "query_timeout"
        elif cause is None and row["status"] == "erro":
            cause = "internal_error"
        failure_stage = row["failed_stage"] or (
            "provedor" if latest_failure else failed_stage_row["name"]
            if failed_stage_row else "execucao_gold" if row["status"] == "timeout"
            else "agente" if row["status"] == "erro" else None
        )
        return {
            "request_id": row["request_id"],
            "iniciada_em": row["started_at"],
            "finalizada_em": row["finished_at"],
            "rota": row["route"],
            "status": "em_andamento" if row["status"] == "in_progress" else row["status"],
            "duracao_total_ms": row["duration_ms"],
            "cache_hit": bool(row["cache_hit"]),
            "origem": row["source"],
            "pergunta_referencia": _reference_questions.get(row["query_id"]),
            "filtros": json.loads(row["filters_json"] or "{}"),
            "resultado": row["outcome"],
            "causa": cause,
            "etapa_falha": failure_stage,
            "provedor_falho": row["failed_provider"] or (
                latest_failure["provider"] if latest_failure else None
            ),
            "recebeu_resposta": row["status"] == "sucesso",
            "recuperada": bool(
                row["recovered"] or (row["status"] == "sucesso" and failed_attempts)
            ),
            "em_andamento": row["status"] == "in_progress",
            "pendente_atrasada": row["status"] == "in_progress" and (
                _now() - datetime.fromisoformat(row["started_at"])
            ).total_seconds() > 30,
            "primeiro_progresso_ms": row["first_progress_ms"],
            "resposta_final_ms": row["final_response_ms"],
            "concordancia_referencia": self._reference_detail(stages),
            "etapas": [
                dict(nome=s["name"], duracao_ms=s["duration_ms"], status=s["status"])
                for s in stages
            ],
            "tentativas": [
                {
                    "numero_tentativa": index,
                    "provedor": a["provider"],
                    "modelo": a["model"],
                    "duracao_ms": a["duration_ms"],
                    "status": a["status"],
                    "tokens_entrada": a["input_tokens"],
                    "tokens_saida": a["output_tokens"],
                    "custo_estimado": a["estimated_cost_usd"],
                    "moeda": "USD" if a["estimated_cost_usd"] is not None else None,
                    "codigo_erro": a["error_code"],
                    "fallback": bool(a["fallback"]),
                    "recuperada": bool(row["recovered"] and a["status"] != "sucesso"),
                }
                for index, a in enumerate(attempts, start=1)
            ],
            "sql_gerado": row["sql_generated"],
            "sql_executado": row["sql_executed"],
            "linhas_retornadas": row["row_count"],
        }

    @staticmethod
    def _reference_detail(stages: list[sqlite3.Row]) -> str:
        checks = [
            stage["status"]
            for stage in stages
            if stage["name"] in {"validacao_referencia", "validacao_referencia_retroativa"}
        ]
        if not checks:
            return "sem_avaliacao"
        return "concordante" if checks[-1] == "sucesso" else "divergente"

    def get_owner_detail(self, request_id: str, owner_user_id: str) -> dict[str, Any] | None:
        with self._connect() as connection:
            self._ensure_schema(connection)
            row = connection.execute(
                """SELECT request_id,duration_ms,source,filters_json,sql_executed,row_count
                   FROM genai_requests WHERE request_id=? AND owner_user_id=?
                   AND status <> 'in_progress'""",
                (request_id, owner_user_id),
            ).fetchone()
        if row is None:
            return None
        return {
            "request_id": row["request_id"],
            "duracao_ms": row["duration_ms"],
            "origem": row["source"],
            "filtros": json.loads(row["filters_json"] or "{}"),
            "sql_executado": row["sql_executed"],
            "linhas_retornadas": row["row_count"],
        }

    def summary(
        self,
        *,
        start: str,
        end: str,
        period_days: int,
        compare_previous: bool = True,
    ) -> dict[str, Any]:
        with self._connect() as connection:
            self._ensure_schema(connection)
            requests = connection.execute(
                """SELECT q.*, EXISTS (
                       SELECT 1 FROM genai_attempts a
                       WHERE a.request_id=q.request_id AND a.status <> 'sucesso'
                   ) AS model_failure
                   FROM genai_requests q WHERE q.started_at >= ? AND q.started_at < ?
                   AND q.status <> 'in_progress' ORDER BY q.started_at""",
                (start, end),
            ).fetchall()
            attempts = connection.execute(
                """SELECT a.*, q.started_at FROM genai_attempts a JOIN genai_requests q
                   ON q.request_id=a.request_id WHERE q.started_at >= ? AND q.started_at < ?
                   AND q.status <> 'in_progress' ORDER BY q.started_at""",
                (start, end),
            ).fetchall()
            verification_rows = connection.execute(
                """SELECT s.request_id, s.status FROM genai_stages s
                   JOIN genai_requests q ON q.request_id=s.request_id
                   WHERE q.started_at >= ? AND q.started_at < ?
                   AND q.status <> 'in_progress' AND q.cache_hit = 0
                   AND s.name IN ('validacao_referencia', 'validacao_referencia_retroativa')
                   ORDER BY s.id""",
                (start, end),
            ).fetchall()
            stale_pending = connection.execute(
                "SELECT COUNT(*) AS total FROM genai_requests "
                "WHERE status='in_progress' AND started_at < ?",
                (_timestamp(_now() - timedelta(seconds=30)),),
            ).fetchone()["total"]
            verification_by_request = {
                row["request_id"]: row["status"] for row in verification_rows
            }
            verified = len(verification_by_request)
            matched = sum(status == "sucesso" for status in verification_by_request.values())
            diverged = sum(status != "sucesso" for status in verification_by_request.values())
        total = len(requests)
        completed = [
            r for r in requests if r["status"] == "sucesso" and r["duration_ms"] is not None
        ]
        latencies = sorted(int(r["duration_ms"]) for r in completed)

        def percentile(values: list[int], p: float) -> int | None:
            if not values:
                return None
            return values[max(0, math.ceil(p * len(values)) - 1)]

        def latency(values: list[int]) -> dict[str, int | None]:
            values.sort()
            return {
                "p50_ms": percentile(values, 0.5),
                "p95_ms": percentile(values, 0.95),
                "base": len(values),
            }

        known_costs = [
            a["estimated_cost_usd"] for a in attempts if a["estimated_cost_usd"] is not None
        ]
        calls = len(attempts)
        calls_with_cost = len(known_costs)
        hits = sum(bool(r["cache_hit"]) for r in requests)
        errors = sum(r["status"] in {"erro", "timeout"} for r in requests)
        successes = sum(r["status"] == "sucesso" for r in requests)
        clean_successes = sum(
            r["status"] == "sucesso" and not r["model_failure"] and not r["recovered"]
            for r in requests
        )
        recovered_requests = sum(
            r["status"] == "sucesso" and (r["recovered"] or r["model_failure"])
            for r in requests
        )
        failure_requests = sum(
            bool(r["model_failure"]) or bool(r["recovered"]) for r in requests
        )
        cancelled = sum(r["status"] == "cancelada" for r in requests)
        no_response = errors
        outcomes = {
            "concluidas_sem_falhas": clean_successes,
            "concluidas_com_falhas": max(0, successes - clean_successes),
            "sem_resposta": no_response,
            "canceladas": cancelled,
        }
        desfechos = {
            key: {
                "quantidade": value,
                "taxa": value / total if total else None,
                "base": total,
            }
            for key, value in outcomes.items()
        }

        model_rows: dict[tuple[str, str], list[sqlite3.Row]] = {}
        for attempt in attempts:
            model_rows.setdefault((attempt["provider"], attempt["model"]), []).append(attempt)
        models = []
        for (provider, model), rows in sorted(model_rows.items()):
            model_costs = [
                r["estimated_cost_usd"] for r in rows if r["estimated_cost_usd"] is not None
            ]
            in_tokens = [r["input_tokens"] for r in rows if r["input_tokens"] is not None]
            out_tokens = [r["output_tokens"] for r in rows if r["output_tokens"] is not None]
            models.append(
                {
                    "provedor": provider,
                    "modelo": model,
                    "chamadas": len(rows),
                    "falhas_modelo": sum(row["status"] != "sucesso" for row in rows),
                    **latency([int(row["duration_ms"]) for row in rows]),
                    **_reference_summary(rows),
                    "tokens_entrada": sum(in_tokens) if in_tokens else None,
                    "tokens_saida": sum(out_tokens) if out_tokens else None,
                    "tentativas_com_tokens_entrada": len(in_tokens),
                    "tentativas_com_tokens_saida": len(out_tokens),
                    "custo_estimado": round(sum(model_costs), 10)
                    if model_costs
                    else (0.0 if not rows else None),
                    "tentativas_com_custo": len(model_costs),
                    "tentativas_total": len(rows),
                    "moeda": "USD" if model_costs else None,
                }
            )

        days = [date.fromisoformat(start[:10]) + timedelta(days=i) for i in range(period_days)]
        daily = []
        for day in days:
            day_start = _timestamp(datetime.combine(day, datetime.min.time(), UTC))
            day_end = _timestamp(
                datetime.combine(day + timedelta(days=1), datetime.min.time(), UTC)
            )
            day_requests = [r for r in requests if day_start <= r["started_at"] < day_end]
            day_latencies = sorted(
                int(r["duration_ms"])
                for r in day_requests
                if r["duration_ms"] is not None and r["status"] == "sucesso"
            )
            day_attempts = [a for a in attempts if day_start <= a["started_at"] < day_end]
            costs = [
                a["estimated_cost_usd"] for a in day_attempts if a["estimated_cost_usd"] is not None
            ]
            daily.append(
                {
                    "data": day.isoformat(),
                    "perguntas": len(day_requests),
                    "total_periodo": len(day_requests),
                    **{
                        key: sum(
                            (row["status"] == "sucesso" and not row["model_failure"]
                             and not row["recovered"])
                            if key == "concluidas_sem_falhas"
                            else (row["status"] == "sucesso"
                                  and (row["model_failure"] or row["recovered"]))
                            if key == "concluidas_com_falhas"
                            else row["status"] in {"erro", "timeout"}
                            if key == "sem_resposta"
                            else row["status"] == "cancelada"
                            for row in day_requests
                        )
                        for key in outcomes
                    },
                    "latencia_p95_ms": day_latencies[
                        max(0, math.ceil(0.95 * len(day_latencies)) - 1)
                    ]
                    if day_latencies
                    else None,
                    "custo_estimado": round(sum(costs), 10)
                    if costs
                    else (0.0 if not day_attempts else None),
                    "moeda": "USD" if costs or not day_attempts else None,
                    **_reference_summary(day_attempts),
                    "respostas_com_tempo": len(day_latencies),
                    "chamadas_modelo": len(day_attempts),
                    "status_chamadas": {
                        status: sum(attempt["status"] == status for attempt in day_attempts)
                        for status in ("sucesso", "erro", "timeout")
                    },
                }
            )

        first_progress = [
            int(row["first_progress_ms"])
            for row in requests
            if row["first_progress_ms"] is not None
        ]
        final_response = [
            int(row["final_response_ms"])
            for row in requests
            if row["final_response_ms"] is not None
        ]
        cache_latencies = [
            int(row["duration_ms"])
            for row in requests
            if row["cache_hit"] and row["duration_ms"] is not None
        ]
        processing_latencies = [
            int(row["duration_ms"])
            for row in requests
            if not row["cache_hit"] and row["duration_ms"] is not None
        ]
        latency_by_model = [
            {
                "provedor": provider,
                "modelo": model,
                "chamadas": len(rows),
                **latency([int(row["duration_ms"]) for row in rows]),
            }
            for (provider, model), rows in sorted(model_rows.items())
        ]
        concordance = {
            "concordantes": matched,
            "divergentes": diverged,
            "sem_avaliacao": max(0, total - verified),
            "recuperadas": recovered_requests,
            "base": verified,
        }
        summary = {
            "periodo_dias": period_days,
            "metricas": {
                "perguntas": total,
                "chamadas_modelo": calls,
                "latencia": {
                    "p50_ms": percentile(latencies, 0.5),
                    "p95_ms": percentile(latencies, 0.95),
                    "base": len(completed),
                },
                "erros": {
                    "quantidade": errors,
                    "taxa": errors / total if total else None,
                    "base": total,
                },
                "falhas": {
                    "quantidade": failure_requests,
                    "taxa": failure_requests / total if total else None,
                    "base": total,
                },
                "sucessos": {
                    "quantidade": successes,
                    "taxa": successes / total if total else None,
                    "base": total,
                },
                "sem_falhas": {
                    "quantidade": clean_successes,
                    "taxa": clean_successes / total if total else None,
                    "base": total,
                },
                "desfechos": desfechos,
                "pendentes_atrasadas": {"quantidade": int(stale_pending), "limite_segundos": 30},
                "latencia_usuario": {
                    "primeiro_progresso": latency(first_progress),
                    "resposta_final": latency(final_response),
                },
                "latencia_cache": {
                    "cache": {"chamadas": sum(bool(r["cache_hit"]) for r in requests),
                              **latency(cache_latencies)},
                    "processamento": {"chamadas": sum(not r["cache_hit"] for r in requests),
                                      **latency(processing_latencies)},
                },
                "latencia_por_modelo": latency_by_model,
                "concordancia_referencia": concordance,
                "precisao": {
                    "quantidade": matched,
                    "taxa": matched / verified if verified else None,
                    "base": verified,
                },
                "cache": {"acertos": hits, "taxa": hits / total if total else None, "base": total},
                "custo_estimado": {
                    "valor": round(sum(known_costs), 10)
                    if known_costs
                    else (0.0 if calls == 0 else None),
                    "moeda": "USD" if known_costs or calls == 0 else None,
                    "tentativas_com_custo": calls_with_cost,
                    "tentativas_total": calls,
                },
            },
            "evolucao": daily,
            "modelos": models,
        }
        if compare_previous:
            previous_end = datetime.fromisoformat(start)
            previous_start = previous_end - timedelta(days=period_days)
            previous = self.summary(
                start=_timestamp(previous_start),
                end=_timestamp(previous_end),
                period_days=period_days,
                compare_previous=False,
            )
            previous_metrics = previous["metricas"]

            def comparison(current: float | int | None, before: float | int | None):
                if current is None or before is None:
                    return {
                        "atual": current,
                        "anterior": before,
                        "variacao_absoluta": None,
                        "variacao_percentual": None,
                    }
                absolute = current - before
                return {
                    "atual": current,
                    "anterior": before,
                    "variacao_absoluta": absolute,
                    "variacao_percentual": (absolute / before * 100) if before else None,
                }

            previous_start_date = previous_start.date().isoformat()
            previous_end_date = (previous_end - timedelta(days=1)).date().isoformat()
            summary["comparacao_periodo_anterior"] = {
                "periodo_dias": period_days,
                "anterior": {"inicio": previous_start_date, "fim": previous_end_date},
                "metricas": {
                    "perguntas": comparison(total, previous_metrics["perguntas"]),
                    "sem_resposta": comparison(errors, previous_metrics["erros"]["quantidade"]),
                    "falhas": comparison(
                        failure_requests, previous_metrics["falhas"]["quantidade"]
                    ),
                    "latencia_p95_ms": comparison(
                        summary["metricas"]["latencia"]["p95_ms"],
                        previous_metrics["latencia"]["p95_ms"],
                    ),
                    "custo_estimado": comparison(
                        sum(day["referencia_paga"] or 0 for day in daily)
                        if any(day["chamadas_com_referencia"] for day in daily) else None,
                        sum(day["referencia_paga"] or 0 for day in previous["evolucao"])
                        if any(day["chamadas_com_referencia"] for day in previous["evolucao"])
                        else None,
                    ),
                },
            }
        return summary


@dataclass
class QuestionTrace:
    request_id: str
    route: str
    store: TelemetryStore
    owner_user_id: str | None = None
    pricing_json: str = "{}"
    started_at: datetime = field(default_factory=_now)
    started_perf: float = field(default_factory=time.perf_counter)
    cache_hit: bool = False
    source: str | None = None
    query_id: str | None = None
    filters: dict[str, Any] = field(default_factory=dict)
    final_stage: str = "processing"
    outcome: str | None = None
    error_code: str | None = None
    failed_stage: str | None = None
    failed_provider: str | None = None
    first_progress_ms: int | None = None
    final_response_ms: int | None = None
    recovered: bool = False
    _finished: bool = False

    def __post_init__(self) -> None:
        self._safe("start", self)

    def _safe(self, operation: str, *args, **kwargs):
        try:
            return getattr(self.store, operation)(*args, **kwargs)
        except Exception as exc:
            logger.warning("Falha de telemetria GenAI (%s).", type(exc).__name__)
            return None

    @contextmanager
    def activate(self):
        token: Token[QuestionTrace | None] = _active_trace.set(self)
        try:
            yield self
        finally:
            _active_trace.reset(token)

    @contextmanager
    def stage(self, name: str):
        started = time.perf_counter()
        status = "sucesso"
        try:
            yield
        except Exception:
            status = "erro"
            raise
        finally:
            duration = max(0, round((time.perf_counter() - started) * 1000))
            self._safe("add_stage", self.request_id, name, duration, status)
            if status != "sucesso":
                self.failed_stage = name

    @contextmanager
    def provider_attempt(self, *, fallback: bool):
        token = _fallback_attempt.set(fallback)
        try:
            yield
        finally:
            _fallback_attempt.reset(token)

    def record_stage(self, name: str, duration_seconds: float, status: str = "sucesso") -> None:
        self._safe(
            "add_stage",
            self.request_id,
            name,
            max(0, round(duration_seconds * 1000)),
            status,
        )
        if status != "sucesso":
            self.failed_stage = name[:80]

    def record_attempt(
        self,
        *,
        provider: str,
        model: str,
        duration_seconds: float,
        status: str,
        input_tokens: int | None = None,
        output_tokens: int | None = None,
        error_code: str | None = None,
        fallback: bool = False,
    ) -> None:
        attempt = {
            "provider": provider[:80],
            "model": model[:160],
            "duration_ms": max(0, round(duration_seconds * 1000)),
            "status": status,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "estimated_cost_usd": _pricing_value(
                provider, model, input_tokens, output_tokens, self.pricing_json
            ),
            "error_code": error_code[:80] if error_code else None,
            "fallback": fallback or _fallback_attempt.get(),
        }
        self._safe("add_attempt", self.request_id, attempt)
        if status != "sucesso":
            self.failed_stage = "provedor"
            self.failed_provider = provider[:80]
            self.error_code = error_code[:80] if error_code else self.error_code

    def record_generated_sql(self, sql: str | None) -> None:
        self._safe("update_query", self.request_id, generated=sql)

    def record_executed_sql(self, sql: str | None, row_count: int | None = None) -> None:
        self._safe("update_query", self.request_id, executed=sql, row_count=row_count)

    def set_response(
        self,
        *,
        source: str,
        query_id: str | None,
        filters: dict[str, Any],
        outcome: str | None = None,
        recovered: bool = False,
    ) -> None:
        self.source = source
        self.query_id = query_id
        self.filters = filters
        self.outcome = outcome or self.outcome
        self.recovered = recovered

    def record_error(self, code: str | None, *, stage: str | None = None) -> None:
        allowed_codes = {
            "provider_not_configured", "provider_unavailable", "query_timeout",
            "gold_unavailable", "guardrail_rejected", "unsupported_question",
            "ambiguous_question", "agent_error", "internal_error",
        }
        self.error_code = code if code in allowed_codes else (self.error_code or "internal_error")
        if stage:
            self.failed_stage = stage[:80]
        elif code in {"provider_not_configured", "provider_unavailable"}:
            self.failed_stage = self.failed_stage or "provedor"
        elif code == "query_timeout":
            self.failed_stage = self.failed_stage or "execucao_sql"
        elif code == "gold_unavailable":
            self.failed_stage = self.failed_stage or "gold"
        elif code in {"ambiguous_question", "guardrail_rejected", "unsupported_question"}:
            self.failed_stage = self.failed_stage or "validacao_pergunta"
        else:
            self.failed_stage = self.failed_stage or "agente"

    def mark_first_progress(self) -> None:
        if self.first_progress_ms is None:
            self.first_progress_ms = max(0, round((time.perf_counter() - self.started_perf) * 1000))

    def mark_final_response(self) -> None:
        if self.final_response_ms is None:
            self.final_response_ms = max(0, round((time.perf_counter() - self.started_perf) * 1000))

    def finish(self, status: Literal["sucesso", "erro", "timeout", "cancelada"]) -> None:
        if self._finished:
            return
        self._finished = True
        duration_ms = max(0, round((time.perf_counter() - self.started_perf) * 1000))
        self._safe("finish", self, status, duration_ms)
        fields = {
            "event": "genai_observability",
            "request_id": self.request_id,
            "route": self.route,
            "status": status,
            "duration_ms": duration_ms,
            "cache_hit": self.cache_hit,
            "final_stage": self.final_stage,
            "source": self.source,
        }
        with suppress(Exception):
            logger.info(
                "genai_observability %s",
                json.dumps(fields, separators=(",", ":"), sort_keys=True),
                extra=fields,
            )


def current_trace() -> QuestionTrace | None:
    return _active_trace.get()


@lru_cache(maxsize=1)
def get_telemetry_store() -> TelemetryStore:
    from app.config import get_settings

    settings = get_settings()
    postgres = settings.observability_postgres_url
    return TelemetryStore(
        settings.observability_db_path,
        settings.observability_retention_days,
        postgres.get_secret_value() if postgres else None,
    )
