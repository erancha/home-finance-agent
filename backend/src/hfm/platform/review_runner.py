"""Starts review graphs, resumes them with validated answers and reports their state.

Core building blocks:
- ReviewRunner: start, answer, recategorize, rescan, clear, status, expected, report and month
  for the API, each on behalf of the signed-in person; every graph invocation runs as a
  background task so a request returns as soon as the review is recorded
- ReviewView: a review's record joined with what its checkpoint knows (questions, totals, report)
- ExpectedView: a finished review's totals with the charges it still expects added
- MonthView: whether a month has a standing review and whether a review may start now
- ReviewNotFoundError, ReviewConflictError, MonthReviewedError, DailyLimitError: the refusals the
  API maps to 404, 409, 409 and 429; a conflict is a review whose status does not allow the request

Every start fetches from the card agents and, unless the person's report memory holds the text
for the same totals, has a model write the report, so starts are rationed per person: a person's
month has one standing review until they clear it, and at most DAILY_REVIEW_LIMIT of their reviews
start in any REVIEW_LIMIT_WINDOW, cleared ones included. A cleared review is gone to the API, and
so is another person's review: both are not found.

A run that reaches a card agent carries the person's ID token in a run-scoped context variable,
set around the invocation and never written anywhere.

A review's status follows its latest invocation: RUNNING while one is in flight, WAITING when it
stopped at the question interrupt, INTERMEDIATE when the graph reached its end with an agent
skipped, COMPLETED when it reached its end with none, FAILED when it raised. Every status change
after the start is written in the same transaction as an event: review.failed for FAILED,
review.status for the others. WAITING, INTERMEDIATE and COMPLETED are written only after the
invocation's last checkpoint, so when the page acts on such an event, every replica's API already
reports the same status. Recategorizing a finished review runs it again, back to the same
status. Rescanning an INTERMEDIATE review fetches only its skipped agents again, and it ends
COMPLETED once none is left skipped. Neither counts as a start. The review id is the checkpoint
thread id. A RUNNING review cannot be cleared.

Every replica runs reviews, so the rules that keep a review consistent live in the database
rather than in one process:
- A review has at most one invocation in flight across every replica. Its run lock is taken
  before its status becomes RUNNING and held until the invocation has recorded its outcome, and
  a request that finds the lock held is refused.
- Every status change applies only from the status it names, so of two requests acting on one
  status only one changes it.
- A RUNNING review whose run lock no one holds lost its invocation with its replica, since the
  lock is released when the replica's process dies; the next replica to start fails it. A review
  another replica runs keeps its lock and is left alone.
- One person's starts are checked against the rations one at a time, under a lock of theirs.
"""
from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncIterator, Mapping
from collections.abc import Set as AbstractSet
from contextlib import AsyncExitStack, asynccontextmanager, nullcontext
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import structlog
from langchain_core.runnables import RunnableConfig
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Command, GraphOutput

from hfm.application.event_sink import ReviewEventSink
from hfm.application.expected import expected_charges, with_expected
from hfm.application.questions import validate_answers, validate_categories
from hfm.application.reconcile import standing_orders
from hfm.application.report import Reports
from hfm.application.review_graph import ReviewState, review_language
from hfm.application.user_token import with_user_token
from hfm.domain.error_codes import ErrorCode, error_payload
from hfm.domain.errors import ReviewError, StaleStatusError
from hfm.domain.events import REVIEW_FAILED, ReviewEvent
from hfm.domain.models import (
    FINISHED_STATUSES,
    CategoryTotal,
    Language,
    Review,
    ReviewStatus,
    StatusChange,
    Transaction,
    User,
)
from hfm.ports import Locks, ReviewRepository

log = structlog.get_logger(__name__)

SETTLE_SECONDS = 30.0
"""How long an answer waits for the review's in-flight run to reach its pause."""

DAILY_REVIEW_LIMIT = 5
REVIEW_LIMIT_WINDOW = timedelta(hours=24)

UNEXPECTED_MESSAGE = "an unexpected error; see the server log"

INTERRUPTED_MESSAGE = "interrupted by a server restart; clear the review and start it again"

ReviewGraph = CompiledStateGraph[ReviewState, None, ReviewState, ReviewState]


class ReviewNotFoundError(KeyError):
    def __init__(self, review_id: str, *, cleared: bool = False) -> None:
        reason = "was cleared" if cleared else "does not exist"
        super().__init__(f"review {review_id!r} {reason}")
        self.code = ErrorCode.REVIEW_CLEARED if cleared else ErrorCode.REVIEW_NOT_FOUND
        self.review_id = review_id


class ReviewConflictError(Exception):
    def __init__(
        self, code: ErrorCode, review_id: str, status: ReviewStatus, reason: str
    ) -> None:
        super().__init__(f"review {review_id!r} is {status}: {reason}")
        self.code = code
        self.review_id = review_id
        self.status = status


class MonthReviewedError(Exception):
    def __init__(self, month: str, review_id: str) -> None:
        super().__init__(f"{month} already has a review; clear it to start a new one")
        self.code = ErrorCode.MONTH_REVIEWED
        self.month = month
        self.review_id = review_id


class DailyLimitError(Exception):
    def __init__(self, limit: int, next_start: datetime) -> None:
        hours = REVIEW_LIMIT_WINDOW / timedelta(hours=1)
        super().__init__(
            f"{limit} reviews were started in the last {hours:g} hours; "
            f"the next can start at {next_start:%Y-%m-%d %H:%M} UTC"
        )
        self.code = ErrorCode.DAILY_LIMIT
        self.limit = limit
        self.next_start = next_start


@dataclass(frozen=True)
class ReviewView:
    id: str
    month: str
    status: ReviewStatus
    created_at: datetime
    questions: list[dict[str, Any]]
    """Wire form of the questions the review is paused on; empty unless it waits for answers."""
    totals: list[CategoryTotal]
    skipped: list[str]
    """Agents the user chose to leave out; the totals lack their spend."""
    report: str | None


@dataclass(frozen=True)
class ExpectedView:
    based_on: str | None
    """The month the expected charges are projected from; None when no earlier month has a
    completed review, and then nothing is expected."""
    transactions: list[Transaction]
    totals: list[CategoryTotal]
    """The review's totals with the expected spend added."""
    standing_orders: Decimal
    """The review's standing-order spend with the expected standing orders added."""


@dataclass(frozen=True)
class MonthView:
    month: str
    review: Review | None
    """The month's standing review; None when it has none."""
    limit: int
    starts_left: int
    """Starts left in the current REVIEW_LIMIT_WINDOW."""
    next_start: datetime | None
    """When a start is next allowed; None while starts are left."""


class ReviewRunner:
    def __init__(
        self,
        graph: ReviewGraph,
        reviews: ReviewRepository,
        sink: ReviewEventSink,
        locks: Locks,
        reports: Reports,
        settle_seconds: float = SETTLE_SECONDS,
        daily_limit: int = DAILY_REVIEW_LIMIT,
    ) -> None:
        self._graph = graph
        self._reviews = reviews
        self._sink = sink
        self._locks = locks
        self._reports = reports
        self._settle_seconds = settle_seconds
        self._daily_limit = daily_limit
        # Key: review id. Value: its invocation in flight on this replica; the strong reference
        # keeps it from being garbage-collected.
        self._runs: dict[str, asyncio.Task[None]] = {}

    async def start(self, user: User, month: str, language: Language, token: str) -> str:
        """The report is written in the language. Raises MonthReviewedError when the person's
        month has a review that is not cleared, and DailyLimitError when their window's starts
        are used up."""
        async with self._locks.hold(_starts_key(user.id)):
            now = datetime.now(UTC)
            view = await self._month_view(user, month, now)
            if view.review is not None:
                raise MonthReviewedError(month, view.review.id)
            if view.next_start is not None:
                raise DailyLimitError(view.limit, view.next_start)
            review_id = str(uuid.uuid4())
            async with self._owning(review_id) as owner:
                await self._reviews.add(
                    Review(review_id, user.id, month, ReviewStatus.RUNNING, now)
                )
        self._schedule(
            review_id, {"month": month, "user_id": user.id, "language": language}, token, owner
        )
        return review_id

    async def month(self, user: User, month: str) -> MonthView:
        return await self._month_view(user, month, datetime.now(UTC))

    async def _month_view(self, user: User, month: str, now: datetime) -> MonthView:
        standing = await self._reviews.standing_for_month(user.id, month)
        recent = await self._reviews.list_created_since(user.id, now - REVIEW_LIMIT_WINDOW)
        starts_left = max(self._daily_limit - len(recent), 0)
        next_start = None
        if starts_left == 0:
            # The start that frees a slot is the one whose expiry leaves limit - 1 inside.
            freeing = recent[len(recent) - self._daily_limit]
            next_start = freeing.created_at + REVIEW_LIMIT_WINDOW
        return MonthView(month, standing, self._daily_limit, starts_left, next_start)

    async def answer(
        self, user: User, review_id: str, answers: Mapping[str, Any], token: str
    ) -> None:
        """Resume the paused review; raises InvalidAnswersError, leaving it paused, when an answer
        names no posed question or holds an illegal value, or a remote question is unanswered.

        The question event goes out before the run reaches its pause, so an answer that arrives
        on this process while the run is in flight waits for it to settle instead of being
        refused. The token is the one a continued fetch forwards, fresh from the person's current
        sign-in.
        """
        running = self._runs.get(review_id)
        if running is not None:
            settled, _ = await asyncio.wait({running}, timeout=self._settle_seconds)
            if not settled:
                raise ReviewConflictError(
                    ErrorCode.REVIEW_BUSY,
                    review_id,
                    ReviewStatus.RUNNING,
                    f"still running after {self._settle_seconds:g} s, not waiting for answers",
                )
        async with self._owning(review_id) as owner:
            await self._expect(
                user,
                review_id,
                {ReviewStatus.WAITING},
                ErrorCode.REVIEW_NOT_WAITING,
                "not waiting for answers",
            )
            snapshot = await self._graph.aget_state(_config(review_id))
            validate_answers(snapshot.values["questions"], answers)
            await self._set_running(review_id, ReviewStatus.WAITING)
        self._schedule(review_id, Command(resume={"answers": dict(answers)}), token, owner)

    async def recategorize(
        self, user: User, review_id: str, categories: Mapping[str, Any]
    ) -> None:
        """Rerun a finished review with categories chosen for its merchants: they are remembered,
        the totals recomputed and the report redone, from the report memory when the totals are
        unchanged. Raises InvalidAnswersError, leaving the review as it was, for a merchant not in
        the review or an illegal category.
        """
        async with self._owning(review_id) as owner:
            review = await self._expect_finished(user, review_id)
            snapshot = await self._graph.aget_state(_config(review_id))
            chosen = validate_categories(snapshot.values["transactions"], categories)
            await self._set_running(review_id, review.status)
        # Recategorizing reaches no card agent, so the run needs no token.
        self._schedule(review_id, {"recategorize": chosen}, None, owner)

    async def rescan(self, user: User, review_id: str, token: str) -> None:
        """Rerun an INTERMEDIATE review against its skipped agents only, each in a new task: an
        agent that now has the statement adds its rows and leaves the skipped set, one that still
        lacks it asks again as on a first fetch, and the totals and the report are redone. The
        token is the one the fetches forward."""
        async with self._owning(review_id) as owner:
            await self._expect(
                user,
                review_id,
                {ReviewStatus.INTERMEDIATE},
                ErrorCode.REVIEW_NOT_INTERMEDIATE,
                "has no skipped card to rescan",
            )
            await self._set_running(review_id, ReviewStatus.INTERMEDIATE)
        self._schedule(review_id, {"rescan": True}, token, owner)

    async def clear(self, user: User, review_id: str) -> None:
        """Free the review's month for a new review; the review is gone to the API afterwards.
        A RUNNING review is refused, since its invocation would go on writing to it."""
        await self.review(user, review_id)
        try:
            await self._reviews.clear(review_id, datetime.now(UTC))
        except StaleStatusError as stale:
            raise ReviewConflictError(
                ErrorCode.REVIEW_BUSY, review_id, stale.status, "still running"
            ) from stale

    async def status(self, user: User, review_id: str) -> ReviewView:
        review = await self.review(user, review_id)
        snapshot = await self._graph.aget_state(_config(review_id))
        # Nodes fill the state as the review progresses, so early on these keys are absent.
        values = snapshot.values
        # The interrupt is checkpointed before WAITING is recorded, so the questions are offered
        # only once the status is WAITING, not on the interrupt alone; until then answers would be
        # refused.
        paused = review.status == ReviewStatus.WAITING
        questions = snapshot.interrupts[0].value["questions"] if paused else []
        return ReviewView(
            id=review.id,
            month=review.month,
            status=review.status,
            created_at=review.created_at,
            questions=questions,
            totals=values.get("totals", []),
            skipped=list(values.get("skipped", {})),
            report=values.get("report"),
        )

    async def expected(self, user: User, review_id: str) -> ExpectedView:
        """The finished review's charges still expected from the person's latest completed review
        of an earlier month; reads only saved reviews and reaches no card agent. An intermediate
        review is no base, since it lacks its skipped agents' charges."""
        review = await self._expect_finished(user, review_id)
        values = (await self._graph.aget_state(_config(review_id))).values
        actual: list[Transaction] = values["transactions"]
        base = await self._reviews.latest_completed_before(user.id, review.month)
        expected: list[Transaction] = []
        if base is not None:
            base_values = (await self._graph.aget_state(_config(base.id))).values
            expected = expected_charges(
                base_values["transactions"], base.month, actual, review.month
            )
        return ExpectedView(
            based_on=None if base is None else base.month,
            transactions=expected,
            totals=with_expected(values["totals"], expected),
            standing_orders=standing_orders([*actual, *expected]),
        )

    async def report(self, user: User, review_id: str, language: Language) -> str:
        """The finished review's report in the language. In its start language it is the text
        the review wrote; in the other, that text translated once and read from the person's
        report memory afterwards, so both say the same thing. Raises ReviewOutdatedError when the
        review has no language, and ReviewError when the translation fails, whose detail stays
        in the log."""
        await self._expect_finished(user, review_id)
        values = (await self._graph.aget_state(_config(review_id))).values
        report: str = values["report"]
        if language == review_language(values):
            return report
        prompt = self._reports.prompt(values)
        # Without the lock, two switches at once would both translate, and the memory would
        # refuse the second text for a prompt and language it already holds.
        async with self._locks.hold(_reports_key(user.id)):
            try:
                return await self._reports.translated(
                    user.id, values["month"], prompt, report, language
                )
            except Exception as error:
                log.error("report translation failed", review_id=review_id, exc_info=error)
                raise ReviewError(ErrorCode.INTERNAL_ERROR, UNEXPECTED_MESSAGE) from error

    async def fail_interrupted(self) -> None:
        """Fail every RUNNING review whose run lock no one holds; called before the runner serves.

        Its invocation died with its replica, so nothing would ever move it on. A review another
        replica runs holds its lock and is left running. A WAITING review needs no process and is
        left to be answered.
        """
        for review in await self._reviews.list_by_status(ReviewStatus.RUNNING):
            async with self._locks.try_hold(_run_key(review.id)) as abandoned:
                if not abandoned:
                    continue
                log.warning("failing a review interrupted by a restart", review_id=review.id)
                try:
                    await self._fail(
                        review.id, error_payload(ErrorCode.REVIEW_INTERRUPTED, INTERRUPTED_MESSAGE)
                    )
                except StaleStatusError:
                    # Its run recorded its outcome between the listing and taking the lock.
                    continue

    async def review(self, user: User, review_id: str) -> Review:
        """The person's review unless it is unknown, another person's or cleared, all of which
        raise ReviewNotFoundError; another person's review looks exactly like an unknown one."""
        try:
            review = await self._reviews.get(review_id)
        except KeyError as error:
            raise ReviewNotFoundError(review_id) from error
        if review.user_id != user.id:
            raise ReviewNotFoundError(review_id)
        if review.cleared_at is not None:
            raise ReviewNotFoundError(review_id, cleared=True)
        return review

    async def drain(self) -> None:
        """Wait until no invocation is in flight, including ones scheduled while waiting."""
        while self._runs:
            await asyncio.wait(set(self._runs.values()))

    async def aclose(self) -> None:
        """Cancel in-flight invocations; their reviews stay RUNNING with their run locks released,
        until the next startup's fail_interrupted on any replica."""
        runs = list(self._runs.values())
        for task in runs:
            task.cancel()
        await asyncio.gather(*runs, return_exceptions=True)

    @asynccontextmanager
    async def _owning(self, review_id: str) -> AsyncIterator[AsyncExitStack]:
        """Take the review's run lock for a request that may set it RUNNING; raises
        ReviewConflictError when a run or another request holds it.

        The lock is taken before the status changes, so a starting replica never fails a review
        whose run is about to begin. When the body raises, the lock is released; otherwise the
        caller hands the yielded stack, which holds it, to the run it schedules.
        """
        owner = AsyncExitStack()
        if not await owner.enter_async_context(self._locks.try_hold(_run_key(review_id))):
            await owner.aclose()
            raise ReviewConflictError(
                ErrorCode.REVIEW_BUSY, review_id, ReviewStatus.RUNNING, "a run of it is in flight"
            )
        try:
            yield owner
        except BaseException:
            await owner.aclose()
            raise

    async def _expect(
        self,
        user: User,
        review_id: str,
        statuses: AbstractSet[ReviewStatus],
        code: ErrorCode,
        reason: str,
    ) -> Review:
        review = await self.review(user, review_id)
        if review.status not in statuses:
            raise ReviewConflictError(code, review_id, review.status, reason)
        return review

    async def _expect_finished(self, user: User, review_id: str) -> Review:
        return await self._expect(
            user, review_id, FINISHED_STATUSES, ErrorCode.REVIEW_NOT_COMPLETED, "not finished"
        )

    async def _set_running(self, review_id: str, before: ReviewStatus) -> None:
        try:
            await self._sink.set_status(review_id, StatusChange(before, ReviewStatus.RUNNING))
        except StaleStatusError as stale:
            # The run lock keeps the status as read, so only a clear can have moved it on.
            assert stale.cleared, stale
            raise ReviewNotFoundError(review_id, cleared=True) from stale

    def _schedule(
        self,
        review_id: str,
        graph_input: ReviewState | Command[Any],
        token: str | None,
        owner: AsyncExitStack,
    ) -> None:
        """owner holds the review's run lock; the run releases it once its outcome is recorded."""
        assert review_id not in self._runs, f"review {review_id!r} already has a run in flight"
        task = asyncio.create_task(self._run(review_id, graph_input, token, owner))
        self._runs[review_id] = task
        task.add_done_callback(lambda done: self._forget(review_id, done))

    async def _run(
        self,
        review_id: str,
        graph_input: ReviewState | Command[Any],
        token: str | None,
        owner: AsyncExitStack,
    ) -> None:
        async with owner:
            try:
                with with_user_token(token) if token is not None else nullcontext():
                    result = await self._graph.ainvoke(
                        graph_input, _config(review_id), version="v2"
                    )
            except Exception as error:
                log.error("review failed", review_id=review_id, exc_info=error)
                await self._fail(review_id, failure_payload(error))
                return
            await self._sink.set_status(
                review_id, StatusChange(ReviewStatus.RUNNING, outcome_status(result))
            )

    async def _fail(self, review_id: str, payload: dict[str, Any]) -> None:
        await self._sink.emit(
            review_id,
            ReviewEvent(REVIEW_FAILED, payload),
            StatusChange(ReviewStatus.RUNNING, ReviewStatus.FAILED),
        )

    def _forget(self, review_id: str, task: asyncio.Task[None]) -> None:
        """A run that raised while recording its own outcome is logged, never dropped silently."""
        assert self._runs[review_id] is task, "a review's runs never overlap"
        del self._runs[review_id]
        if not task.cancelled() and task.exception() is not None:
            log.error("review run crashed", exc_info=task.exception())


def outcome_status(result: GraphOutput[ReviewState]) -> ReviewStatus:
    """The status an invocation that did not raise leaves the review in."""
    if result.interrupts:
        return ReviewStatus.WAITING
    return ReviewStatus.INTERMEDIATE if result.value["skipped"] else ReviewStatus.COMPLETED


def failure_payload(error: Exception) -> dict[str, Any]:
    """ReviewError messages are written for the user; any other error's detail stays in the log."""
    if isinstance(error, ReviewError):
        return error_payload(error.code, str(error), **error.params)
    return error_payload(ErrorCode.INTERNAL_ERROR, UNEXPECTED_MESSAGE)


def _run_key(review_id: str) -> str:
    """The lock held while a run of the review is in flight on any replica."""
    return f"review:{review_id}"


def _starts_key(user_id: str) -> str:
    """The lock one person's starts are checked under, so concurrent starts count each other."""
    return f"starts:{user_id}"


def _reports_key(user_id: str) -> str:
    """The lock one person's report translations are made under, so each is made once."""
    return f"reports:{user_id}"


def _config(review_id: str) -> RunnableConfig:
    return {"configurable": {"thread_id": review_id}}
