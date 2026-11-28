"""Postgres implementations of the persistence ports.

Core building blocks:
- PostgresReviewRepository: review rows; a unique index keeps one review per user and month
  uncleared, and a clear applies only to a review that is not running
- PostgresReviewEventStore: per-review event log; each append locks the review's row, so sequence
  numbers never collide and a status change the event carries is checked against the locked row
  and written in the same transaction
- PostgresMerchantMemory: per-user merchant key to category upserts
- PostgresReportMemory: per-user prompt digest and language to report text, written once; a
  write forgets the user's rows older than the retention it was built with

Each call runs in its own session; a write commits before the call returns.
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterable
from datetime import datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from hfm.adapters.postgres.orm import (
    MerchantMemoryRow,
    ReportMemoryRow,
    ReviewEventRow,
    ReviewRow,
)
from hfm.domain.errors import StaleStatusError
from hfm.domain.events import ReviewEvent
from hfm.domain.models import Language, Review, ReviewStatus, StatusChange

UNIQUE_VIOLATION = "23505"


class PostgresReviewRepository:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def add(self, review: Review) -> None:
        try:
            async with self._sessions.begin() as session:
                session.add(
                    ReviewRow(
                        id=review.id,
                        user_id=review.user_id,
                        month=review.month,
                        status=review.status.value,
                        created_at=review.created_at,
                        cleared_at=review.cleared_at,
                    )
                )
        except IntegrityError as error:
            if getattr(error.orig, "sqlstate", None) == UNIQUE_VIOLATION:
                raise ValueError(
                    f"review {review.id} or a standing review of {review.month} for user"
                    f" {review.user_id} already exists"
                ) from error
            raise

    async def get(self, review_id: str) -> Review:
        async with self._sessions() as session:
            row = await session.get(ReviewRow, review_id)
        if row is None:
            raise KeyError(review_id)
        return _review(row)

    async def list_by_status(self, status: ReviewStatus) -> list[Review]:
        async with self._sessions() as session:
            rows = await session.scalars(
                select(ReviewRow)
                .where(ReviewRow.status == status.value)
                .order_by(ReviewRow.created_at)
            )
            return [_review(row) for row in rows]

    async def standing_for_month(self, user_id: str, month: str) -> Review | None:
        async with self._sessions() as session:
            row = await session.scalar(
                select(ReviewRow).where(
                    ReviewRow.user_id == user_id,
                    ReviewRow.month == month,
                    ReviewRow.cleared_at.is_(None),
                )
            )
        return None if row is None else _review(row)

    async def latest_completed_before(self, user_id: str, month: str) -> Review | None:
        # YYYY-MM months order as text.
        async with self._sessions() as session:
            row = await session.scalar(
                select(ReviewRow)
                .where(
                    ReviewRow.user_id == user_id,
                    ReviewRow.month < month,
                    ReviewRow.status == ReviewStatus.COMPLETED.value,
                    ReviewRow.cleared_at.is_(None),
                )
                .order_by(ReviewRow.month.desc())
                .limit(1)
            )
        return None if row is None else _review(row)

    async def list_created_since(self, user_id: str, since: datetime) -> list[Review]:
        async with self._sessions() as session:
            rows = await session.scalars(
                select(ReviewRow)
                .where(ReviewRow.user_id == user_id, ReviewRow.created_at >= since)
                .order_by(ReviewRow.created_at)
            )
            return [_review(row) for row in rows]

    async def clear(self, review_id: str, at: datetime) -> None:
        async with self._sessions.begin() as session:
            row = await session.get(ReviewRow, review_id, with_for_update=True)
            if row is None:
                raise KeyError(review_id)
            # A running review is never cleared, so the refusal names it as not cleared.
            if row.status == ReviewStatus.RUNNING.value:
                raise StaleStatusError(review_id, ReviewStatus.RUNNING, cleared=False)
            row.cleared_at = at


def _review(row: ReviewRow) -> Review:
    return Review(
        id=row.id,
        user_id=row.user_id,
        month=row.month,
        status=ReviewStatus(row.status),
        created_at=row.created_at,
        cleared_at=row.cleared_at,
    )


class PostgresReviewEventStore:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def append(
        self, review_id: str, event: ReviewEvent, change: StatusChange | None = None
    ) -> int:
        async with self._sessions.begin() as session:
            locked = (
                await session.execute(
                    select(ReviewRow.status, ReviewRow.cleared_at)
                    .where(ReviewRow.id == review_id)
                    .with_for_update()
                )
            ).one_or_none()
            if locked is None:
                raise KeyError(review_id)
            if change is not None:
                status, cleared = ReviewStatus(locked.status), locked.cleared_at is not None
                if status != change.before or cleared:
                    raise StaleStatusError(review_id, status, cleared)
                await session.execute(
                    update(ReviewRow)
                    .where(ReviewRow.id == review_id)
                    .values(status=change.after.value)
                )
            last: int | None = await session.scalar(
                select(func.coalesce(func.max(ReviewEventRow.seq), 0)).where(
                    ReviewEventRow.review_id == review_id
                )
            )
            assert last is not None, "coalesce(max(seq), 0) always yields a row"
            seq = last + 1
            session.add(
                ReviewEventRow(review_id=review_id, seq=seq, type=event.type, data=event.data)
            )
        return seq

    async def list(self, review_id: str, after_seq: int = 0) -> list[tuple[int, ReviewEvent]]:
        async with self._sessions() as session:
            rows = await session.scalars(
                select(ReviewEventRow)
                .where(ReviewEventRow.review_id == review_id, ReviewEventRow.seq > after_seq)
                .order_by(ReviewEventRow.seq)
            )
            return [(row.seq, ReviewEvent(type=row.type, data=row.data)) for row in rows]


class PostgresMerchantMemory:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def lookup(self, user_id: str, keys: Iterable[str]) -> dict[str, str]:
        async with self._sessions() as session:
            rows = await session.execute(
                select(MerchantMemoryRow.merchant_key, MerchantMemoryRow.category).where(
                    MerchantMemoryRow.user_id == user_id,
                    MerchantMemoryRow.merchant_key.in_(list(keys)),
                )
            )
            return {key: category for key, category in rows}

    async def remember(self, user_id: str, key: str, category: str) -> None:
        statement = insert(MerchantMemoryRow).values(
            user_id=user_id, merchant_key=key, category=category
        )
        statement = statement.on_conflict_do_update(
            index_elements=[MerchantMemoryRow.user_id, MerchantMemoryRow.merchant_key],
            set_={"category": category, "updated_at": func.now()},
        )
        async with self._sessions.begin() as session:
            await session.execute(statement)


class PostgresReportMemory:
    def __init__(self, sessions: async_sessionmaker[AsyncSession], retention: timedelta) -> None:
        self._sessions = sessions
        self._retention = retention

    async def lookup(self, user_id: str, prompt: str, language: Language) -> str | None:
        async with self._sessions() as session:
            return await session.scalar(
                select(ReportMemoryRow.text).where(
                    ReportMemoryRow.user_id == user_id,
                    ReportMemoryRow.prompt_digest == _digest(prompt),
                    ReportMemoryRow.language == language,
                )
            )

    async def remember(
        self, user_id: str, month: str, prompt: str, language: Language, text: str
    ) -> None:
        async with self._sessions.begin() as session:
            await session.execute(
                delete(ReportMemoryRow).where(
                    ReportMemoryRow.user_id == user_id,
                    ReportMemoryRow.written_at < func.now() - self._retention,
                )
            )
            session.add(
                ReportMemoryRow(
                    user_id=user_id,
                    prompt_digest=_digest(prompt),
                    language=language,
                    month=month,
                    prompt=prompt,
                    text=text,
                )
            )


def _digest(prompt: str) -> str:
    return hashlib.sha256(prompt.encode()).hexdigest()
