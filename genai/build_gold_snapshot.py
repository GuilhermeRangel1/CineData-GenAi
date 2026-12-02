"""Empacota uma cópia íntegra do catálogo público para builds que a solicitam."""

import gzip
import hashlib
import os
import shutil
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

GOLD_SHA256 = "d4148542670284ef9e87d686fe7124f7a9c3ae5d1a62d19ad45ee685208b4eb7"
GOLD_URL = (
    "https://media.githubusercontent.com/media/GuilhermeRangel1/CineData-GenAi/"
    "866f778fe917df935309bdbe52e4d41fd3afc5dd/data/cinerocket.db"
)
TARGET = Path(__file__).resolve().parent / "app" / "cinedata-gold.db.gz"


def build_snapshot() -> None:
    with TemporaryDirectory(prefix="cinedata-build-") as tmp:
        source = Path(tmp) / "gold.db"
        with urlopen(GOLD_URL, timeout=60) as download, source.open("wb") as output:
            shutil.copyfileobj(download, output)
        with source.open("rb") as downloaded:
            if hashlib.file_digest(downloaded, "sha256").hexdigest() != GOLD_SHA256:
                raise RuntimeError("O checksum do catálogo Gold não confere.")
        with sqlite3.connect(source) as connection:
            connection.executescript(
                """
                ALTER TABLE bridge_movie_person RENAME TO original_credits;
                CREATE TABLE bridge_movie_person (
                    sk_movie_id VARCHAR(64) NOT NULL REFERENCES dim_movies(sk_movie_id)
                        ON DELETE CASCADE,
                    sk_person_id VARCHAR(64) NOT NULL REFERENCES dim_people(sk_person_id)
                        ON DELETE CASCADE,
                    PRIMARY KEY (sk_movie_id, sk_person_id)
                ) WITHOUT ROWID;
                INSERT INTO bridge_movie_person(sk_movie_id, sk_person_id)
                    SELECT sk_movie_id, sk_person_id FROM original_credits;
                DROP TABLE original_credits;
                DROP INDEX IF EXISTS ix_dim_people_tipo_sk_person;
                DROP INDEX IF EXISTS ix_dim_people_nome_pessoa;
                VACUUM;
                """
            )
            if connection.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise RuntimeError("A cópia compacta do Gold falhou na verificação de integridade.")
        if source.stat().st_size >= 480 * 1024**2:
            raise RuntimeError("O catálogo compactado ultrapassa a área temporária reservada.")
        with source.open("rb") as database, gzip.open(TARGET, "wb", compresslevel=6) as archive:
            shutil.copyfileobj(database, archive)
    print(f"Catálogo Gold empacotado ({TARGET.stat().st_size:,} bytes).")


if __name__ == "__main__" and os.getenv("GENAI_PACKAGED_GOLD_ENABLED") == "true":
    build_snapshot()
