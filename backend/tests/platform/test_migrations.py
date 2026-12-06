"""The migration run alone prepares every table the app needs, the checkpointer's included, and
moves existing data onto the current statuses."""

import json
import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from langgraph.checkpoint.base import empty_checkpoint
from langgraph.checkpoint.postgres.base import MIGRATIONS
from psycopg import AsyncConnection

from hfm.platform.checkpointer import libpq_dsn, open_checkpointer


async def _scalar(pg_url: str, sql: str) -> object:
    async with await AsyncConnection.connect(libpq_dsn(pg_url)) as conn:
        row = await (await conn.execute(sql)).fetchone()
    assert row is not None
    return row[0]


async def test_migration_run_creates_the_checkpoint_tables_at_their_latest_version(
    pg_url: str,
) -> None:
    version = await _scalar(pg_url, "SELECT max(v) FROM checkpoint_migrations")
    assert version == len(MIGRATIONS) - 1


async def test_opening_the_checkpointer_leaves_table_setup_to_the_migration_run(
    pg_url: str,
) -> None:
    async with await AsyncConnection.connect(libpq_dsn(pg_url), autocommit=True) as conn:
        await conn.execute("DROP TABLE IF EXISTS checkpoint_migrations")
    config = {"configurable": {"thread_id": "t-no-setup", "checkpoint_ns": ""}}
    async with open_checkpointer(libpq_dsn(pg_url)) as saver:
        await saver.aput(
            config, empty_checkpoint(), {"source": "input", "step": 0, "parents": {}}, {}
        )
    assert await _scalar(pg_url, "SELECT to_regclass('checkpoint_migrations')") is None


BACKEND_DIR = Path(__file__).resolve().parents[2]


@pytest.fixture
def at_revision(pg_url: str) -> Iterator[Config]:
    """Alembic aimed at the test database; the database is back at head after the test."""
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = pg_url
    try:
        yield config
        command.upgrade(config, "head")
    finally:
        if previous is None:
            del os.environ["DATABASE_URL"]
        else:
            os.environ["DATABASE_URL"] = previous


async def _review_with_totals(pg_url: str, review_id: str, skipped: list[str]) -> None:
    async with await AsyncConnection.connect(libpq_dsn(pg_url), autocommit=True) as conn:
        await conn.execute(
            "INSERT INTO reviews (id, user_id, month, status, created_at)"
            " VALUES (%s, 'u1', %s, 'completed', now())",
            (review_id, f"2026-0{len(skipped) + 1}"),
        )
        for seq, data in enumerate([{"skipped": ["amex"]}, {"skipped": skipped}], start=1):
            await conn.execute(
                "INSERT INTO review_events (review_id, seq, type, data)"
                " VALUES (%s, %s, 'review.totals', %s)",
                (review_id, seq, json.dumps(data)),
            )


async def test_a_completed_review_whose_latest_totals_skip_a_card_becomes_intermediate(
    pg_url: str, at_revision: Config
) -> None:
    command.downgrade(at_revision, "0007")
    await _review_with_totals(pg_url, "m-skipped", ["amex"])
    await _review_with_totals(pg_url, "m-loaded", [])

    command.upgrade(at_revision, "0008")

    statuses = "SELECT string_agg(id || '=' || status, ',' ORDER BY id) FROM reviews"
    assert await _scalar(pg_url, statuses) == "m-loaded=completed,m-skipped=intermediate"
    last = (
        "SELECT data->>'status' FROM review_events WHERE review_id = 'm-skipped'"
        " ORDER BY seq DESC LIMIT 1"
    )
    assert await _scalar(pg_url, last) == "intermediate"
    assert await _scalar(
        pg_url, "SELECT count(*) FROM review_events WHERE review_id = 'm-loaded'"
    ) == 2

    command.downgrade(at_revision, "0007")
    assert await _scalar(
        pg_url, "SELECT status FROM reviews WHERE id = 'm-skipped'"
    ) == "completed"
