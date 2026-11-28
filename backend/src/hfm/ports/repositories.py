"""Persistence ports for reviews, their event logs and the merchant-category memory.

Core building blocks:
- ReviewRepository: stores reviews and when they were cleared; a person's month has at most one
  review that is not cleared
- ReviewEventStore: append-only per-review event log with sequence numbers; after a review is
  added, its status changes only through this store, so every change is also an event in its log,
  and only from the status the change names
- MerchantMemory: merchant key to category lookups learned from each person's own choices
- ReportMemory: the report text each of a person's recent review prompts got, per language

Every row belongs to one user, named by their Google account id.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from typing import Protocol, runtime_checkable

from hfm.domain.events import ReviewEvent
from hfm.domain.models import Language, Review, ReviewStatus, StatusChange


@runtime_checkable
class ReviewRepository(Protocol):
    async def add(self, review: Review) -> None:
        """Store a new review; raises ValueError when its id exists or the user's month already
        has a review that is not cleared."""
        ...

    async def get(self, review_id: str) -> Review:
        """Return the review; raises KeyError when the id is unknown."""
        ...

    async def list_by_status(self, status: ReviewStatus) -> list[Review]:
        """Return every review with the status, oldest first."""
        ...

    async def standing_for_month(self, user_id: str, month: str) -> Review | None:
        """Return the user's review of the month that is not cleared; None when there is none."""
        ...

    async def latest_completed_before(self, user_id: str, month: str) -> Review | None:
        """Return the user's completed review, not cleared, of the latest month before month;
        None when there is none."""
        ...

    async def list_created_since(self, user_id: str, since: datetime) -> list[Review]:
        """Return the user's reviews created at or after since, cleared or not, oldest first."""
        ...

    async def clear(self, review_id: str, at: datetime) -> None:
        """Record when the review was cleared; raises KeyError when the id is unknown and
        StaleStatusError, clearing nothing, while it is RUNNING."""
        ...


@runtime_checkable
class ReviewEventStore(Protocol):
    async def append(
        self, review_id: str, event: ReviewEvent, change: StatusChange | None = None
    ) -> int:
        """Append the event and return its sequence number, 1-based per review.

        When a change is given, the review's status changes with it in the same transaction, so a
        reader of the log never learns of a status the review does not show yet. A change the
        review no longer allows raises StaleStatusError and appends nothing. Raises KeyError for
        an unknown id.
        """
        ...

    async def list(self, review_id: str, after_seq: int = 0) -> list[tuple[int, ReviewEvent]]:
        """Return (sequence, event) pairs with sequence above after_seq, in order."""
        ...


@runtime_checkable
class MerchantMemory(Protocol):
    async def lookup(self, user_id: str, keys: Iterable[str]) -> dict[str, str]:
        """Return key to category for the keys the user has chosen before; others are omitted."""
        ...

    async def remember(self, user_id: str, key: str, category: str) -> None:
        """Store the user's category for the key, replacing any earlier one."""
        ...


@runtime_checkable
class ReportMemory(Protocol):
    """The prompt is the language-free table of a review's totals, so one prompt holds a text in
    each language the person read it in."""

    async def lookup(self, user_id: str, prompt: str, language: Language) -> str | None:
        """Return the text in the language the user got for exactly this prompt; None when the
        memory holds none, including one written longer ago than the implementation's
        retention."""
        ...

    async def remember(
        self, user_id: str, month: str, prompt: str, language: Language, text: str
    ) -> None:
        """Store the text in the language for the prompt of the user's review of the month, a
        prompt and language the memory does not hold; raises when it does. An implementation may
        forget the user's texts past its retention here, so reading costs nothing."""
        ...
