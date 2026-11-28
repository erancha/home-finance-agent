"""Failures the review reports to its callers."""
from __future__ import annotations

from hfm.domain.error_codes import ErrorCode
from hfm.domain.models import ReviewStatus


class ReviewError(Exception):
    """A failure whose message is written for the person; the page translates its code and
    fills the text from its params, which have camelCase keys."""

    def __init__(self, code: ErrorCode, message: str, **params: object) -> None:
        super().__init__(message)
        self.code = code
        self.params = params


class ReviewOutdatedError(ReviewError):
    """A review whose checkpoint predates reviews having a language; only clearing it and
    starting it again gives it one."""

    def __init__(self) -> None:
        super().__init__(
            ErrorCode.REVIEW_OUTDATED, "the review has no language; clear it and start it again"
        )


class AgentUnusableError(ReviewError):
    """Read by the person as "<agent> <reason>", so the reason is a predicate: "could not be
    reached at ...", "advertises no JSON-RPC interface"."""

    def __init__(self, agent: str, reason: str) -> None:
        super().__init__(ErrorCode.AGENT_UNUSABLE, f"{agent} {reason}", agent=agent)
        self.agent = agent
        self.reason = reason


class InvalidAnswersError(ReviewError):
    def __init__(
        self, missing: list[str], unknown: list[str], invalid: dict[str, str]
    ) -> None:
        super().__init__(
            ErrorCode.INVALID_ANSWERS,
            f"invalid answers: missing={missing}, unknown={unknown}, invalid={invalid}",
            missing=missing,
            unknown=unknown,
            invalid=invalid,
        )
        self.missing = missing
        self.unknown = unknown
        self.invalid = invalid


class InvalidTokenError(Exception):
    """An ID token that fails verification; the reason is written for the person who sent it,
    and the code says whether the sign-in expired or the token is unusable."""

    def __init__(self, reason: str, code: ErrorCode) -> None:
        super().__init__(reason)
        self.reason = reason
        self.code = code


class StaleStatusError(Exception):
    """A write refused because the review's status or clearing moved on since it was read."""

    def __init__(self, review_id: str, status: ReviewStatus, cleared: bool) -> None:
        state = "cleared" if cleared else status
        super().__init__(f"review {review_id!r} is {state}")
        self.review_id = review_id
        self.status = status
        self.cleared = cleared
