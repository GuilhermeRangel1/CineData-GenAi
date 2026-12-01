"""Fixtures compartilhadas pelos testes da API."""

import pytest
from fastapi.testclient import TestClient

from app import observability as observability_module
from app.config import get_settings
from app.main import app


@pytest.fixture(autouse=True)
def isolate_observability_database(monkeypatch, tmp_path):
    """Keep request telemetry from tests out of the developer's local database."""

    monkeypatch.setenv(
        "GENAI_OBSERVABILITY_DB_PATH", str(tmp_path / "observability.sqlite3")
    )
    get_settings.cache_clear()
    observability_module.get_telemetry_store.cache_clear()
    yield
    observability_module.get_telemetry_store.cache_clear()
    get_settings.cache_clear()


@pytest.fixture
def client() -> TestClient:
    """Cliente HTTP local sem servidor ou chamadas externas."""

    return TestClient(app)
