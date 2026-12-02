"""Acesso controlado e somente leitura à base Gold SQLite."""

import gzip
import os
import shutil
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile, gettempdir
from threading import Lock
from typing import Any

import httpx

from app.errors import GoldInvalidError, GoldUnavailableError

EXPECTED_TABLES = frozenset(
    {
        "dim_movies",
        "fact_movies_performance",
        "dim_genres",
        "dim_people",
        "dim_companies",
        "dim_reviews",
        "movie_reviews",
        "bridge_movie_genre",
        "bridge_movie_person",
        "bridge_movie_company",
    }
)
_unpack_lock = Lock()


def unpack_packaged_gold() -> Path:
    archive = Path(__file__).with_name("cinedata-gold.db.gz")
    target = Path(gettempdir()) / "cinedata-gold-packaged.db"
    with _unpack_lock:
        if target.is_file():
            return target
        if not archive.is_file():
            raise GoldUnavailableError("A cópia empacotada da base Gold não está disponível.")
        with NamedTemporaryFile(dir=target.parent, delete=False) as temporary:
            path = Path(temporary.name)
            try:
                with gzip.open(archive, "rb") as source:
                    shutil.copyfileobj(source, temporary)
                temporary.close()
                os.replace(path, target)
            finally:
                path.unlink(missing_ok=True)
    return target


@dataclass(frozen=True)
class GoldReadiness:
    """Informações mínimas obtidas durante a validação do Gold."""

    path: Path
    tables: frozenset[str]


class GoldDatabase:
    """Abre o arquivo Gold em URI SQLite `mode=ro` e valida sua estrutura."""

    def __init__(self, path: Path, timeout_seconds: float = 5.0) -> None:
        self.path = path.expanduser().resolve()
        self.timeout_seconds = timeout_seconds

    @property
    def remote(self) -> bool:
        return False

    @property
    def revision(self) -> str:
        stat = self.path.stat()
        return f"{stat.st_size}:{stat.st_mtime_ns}"

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        """Fornece uma conexão read-only e a fecha ao final do uso."""

        self._validate_file()
        uri = f"file:{self.path.as_posix()}?mode=ro"
        try:
            connection = sqlite3.connect(uri, uri=True, timeout=self.timeout_seconds)
        except sqlite3.Error as exc:
            raise GoldUnavailableError("A base Gold não está acessível.") from exc

        try:
            yield connection
        finally:
            connection.close()

    def check_readiness(self) -> GoldReadiness:
        """Valida integridade SQLite e presença das tabelas Gold esperadas."""

        with self.connect() as connection:
            integrity = connection.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise GoldInvalidError("A base Gold falhou na verificação de integridade.")

            rows = connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
            tables = frozenset(row[0] for row in rows)

        missing = EXPECTED_TABLES - tables
        if missing:
            raise GoldInvalidError("A base Gold não contém todas as tabelas esperadas.")

        return GoldReadiness(path=self.path, tables=tables)

    def _validate_file(self) -> None:
        if not self.path.is_file():
            raise GoldUnavailableError("A base Gold não está disponível.")

        try:
            with self.path.open("rb") as database_file:
                header = database_file.read(64)
        except OSError as exc:
            raise GoldUnavailableError("A base Gold não está acessível.") from exc

        if header.startswith(b"version https://git-lfs.github.com/spec/v1"):
            raise GoldUnavailableError("O objeto Git LFS da base Gold não foi baixado.")


class RemoteCursor:
    def __init__(self, result: dict[str, Any]) -> None:
        self.description = tuple((column["name"],) for column in result["cols"])
        decoders = {"integer": int, "float": float, "text": str}
        self.rows = [
            tuple(None if cell["type"] == "null" else decoders[cell["type"]](cell["value"])
                  for cell in row)
            for row in result["rows"]
        ]

    def fetchone(self) -> tuple[Any, ...] | None:
        return self.rows[0] if self.rows else None

    def fetchall(self) -> list[tuple[Any, ...]]:
        return self.rows

    def fetchmany(self, count: int) -> list[tuple[Any, ...]]:
        return self.rows[:count]


class TursoGoldDatabase(GoldDatabase):
    """Consulta o catálogo remoto com uma credencial de somente leitura."""

    def __init__(
        self, url: str, token: str, revision: str, timeout_seconds: float
    ) -> None:
        self.url = url.replace("libsql://", "https://", 1).rstrip("/") + "/v2/pipeline"
        self.token = token
        self.timeout_seconds = timeout_seconds
        self.catalog_revision = revision
        self.client = httpx.Client(
            headers={"Authorization": f"Bearer {token}"}, follow_redirects=False
        )

    @property
    def remote(self) -> bool:
        return True

    @property
    def revision(self) -> str:
        return self.catalog_revision

    @contextmanager
    def connect(self) -> Iterator["TursoGoldDatabase"]:
        yield self

    def check_readiness(self) -> GoldReadiness:
        rows = self.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
        tables = frozenset(row[0] for row in rows)
        if EXPECTED_TABLES - tables:
            raise GoldInvalidError("A base Gold não contém todas as tabelas esperadas.")
        return GoldReadiness(path=Path(self.catalog_revision), tables=tables)

    def execute(
        self, sql: str, parameters: tuple = (), *, timeout: float | None = None
    ) -> RemoteCursor:
        arguments = [
            {"type": "null"} if value is None else
            {"type": "integer", "value": str(value)} if isinstance(value, int) else
            {"type": "float", "value": value} if isinstance(value, float) else
            {"type": "text", "value": str(value)}
            for value in parameters
        ]
        try:
            response = self.client.post(
                self.url,
                timeout=timeout or self.timeout_seconds,
                json={"requests": [
                    {"type": "execute", "stmt": {"sql": sql, "args": arguments}},
                    {"type": "close"},
                ]},
            )
            response.raise_for_status()
            result = response.json()["results"][0]
        except httpx.TimeoutException as exc:
            raise sqlite3.OperationalError("interrupted") from exc
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            raise sqlite3.OperationalError("Catálogo remoto indisponível.") from exc
        if result["type"] != "ok":
            raise sqlite3.OperationalError("Consulta rejeitada pelo catálogo remoto.")
        return RemoteCursor(result["response"]["result"])
