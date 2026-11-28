"""The Postgres report memory: one text per person, prompt and language, kept for its retention."""

import hashlib
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from hfm.adapters.postgres.orm import ReportMemoryRow
from hfm.adapters.postgres.repositories import PostgresReportMemory
from hfm.platform.db import build_engine, session_factory
from tests.conftest import BACKEND_DIR

USER = "1001"
OTHER_USER = "1002"
RETENTION = timedelta(days=90)


@pytest.fixture
async def sessions(pg_url: str) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = build_engine(pg_url)
    yield session_factory(engine)
    await engine.dispose()


async def age_report(sessions, user_id: str, prompt_text: str, age: timedelta) -> None:
    """Backdates a remembered report's write time, as a long-kept row looks."""
    async with sessions.begin() as session:
        await session.execute(
            update(ReportMemoryRow)
            .where(ReportMemoryRow.user_id == user_id, ReportMemoryRow.prompt == prompt_text)
            .values(written_at=datetime.now(UTC) - age)
        )


async def test_report_memory_returns_the_users_own_text_for_each_exact_prompt(sessions) -> None:
    reports = PostgresReportMemory(sessions, RETENTION)
    await reports.remember(USER, "2026-09", "prompt", "en", "a report")
    await reports.remember(USER, "2026-09", "changed", "en", "a new report")
    await reports.remember(OTHER_USER, "2026-09", "prompt", "en", "another report")
    assert await reports.lookup(USER, "prompt", "en") == "a report"
    assert await reports.lookup(USER, "changed", "en") == "a new report"
    assert await reports.lookup(USER, "prompt ", "en") is None
    assert await reports.lookup(OTHER_USER, "prompt", "en") == "another report"
    async with sessions() as session:
        stored = await session.scalars(
            select(ReportMemoryRow.month).where(ReportMemoryRow.user_id == USER)
        )
    assert list(stored) == ["2026-09", "2026-09"]


async def test_report_memory_keeps_one_text_per_language_of_a_prompt(sessions) -> None:
    reports = PostgresReportMemory(sessions, RETENTION)
    await reports.remember(USER, "2026-09", "bilingual", "he", "דוח")

    assert await reports.lookup(USER, "bilingual", "en") is None

    await reports.remember(USER, "2026-09", "bilingual", "en", "a report")

    assert await reports.lookup(USER, "bilingual", "he") == "דוח"
    assert await reports.lookup(USER, "bilingual", "en") == "a report"


async def test_report_memory_forgets_the_users_rows_past_retention_when_it_writes(
    sessions,
) -> None:
    reports = PostgresReportMemory(sessions, RETENTION)
    await reports.remember(USER, "2026-07", "old", "en", "an old report")
    await reports.remember(USER, "2026-08", "recent", "en", "a recent report")
    await reports.remember(OTHER_USER, "2026-07", "old", "en", "someone else's old report")
    await age_report(sessions, USER, "old", RETENTION + timedelta(days=1))
    await age_report(sessions, USER, "recent", RETENTION - timedelta(days=1))
    await age_report(sessions, OTHER_USER, "old", RETENTION + timedelta(days=1))
    assert await reports.lookup(USER, "old", "en") == "an old report"

    await reports.remember(USER, "2026-09", "new", "en", "a new report")

    assert await reports.lookup(USER, "old", "en") is None
    assert await reports.lookup(USER, "recent", "en") == "a recent report"
    assert await reports.lookup(USER, "new", "en") == "a new report"
    assert await reports.lookup(OTHER_USER, "old", "en") == "someone else's old report"


async def test_existing_rows_read_as_english(
    pg_url: str, sessions, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every report written before reports had a language was written in English."""
    monkeypatch.setenv("DATABASE_URL", pg_url)
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.downgrade(config, "0006")
    async with sessions.begin() as session:
        await session.execute(
            text(
                "INSERT INTO report_memory (user_id, prompt_digest, month, prompt, text)"
                " VALUES (:user, :digest, '2026-06', 'unused', 'an English report')"
            ),
            {"user": USER, "digest": hashlib.sha256(b"older prompt").hexdigest()},
        )

    command.upgrade(config, "head")

    reports = PostgresReportMemory(sessions, RETENTION)
    assert await reports.lookup(USER, "older prompt", "en") == "an English report"
    assert await reports.lookup(USER, "older prompt", "he") is None
