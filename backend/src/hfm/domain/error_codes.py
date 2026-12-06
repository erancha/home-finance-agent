"""The stable codes every error the manager sends carries, which the page translates.

Core building blocks:
- ErrorCode: the closed set of codes; the page keys its translations on these values
- error_payload: the shape of an API error's detail and of a review.failed event's data
"""
from __future__ import annotations

from enum import StrEnum
from typing import Any


class ErrorCode(StrEnum):
    NOT_SIGNED_IN = "not-signed-in"
    SIGN_IN_EXPIRED = "sign-in-expired"
    SIGN_IN_INVALID = "sign-in-invalid"
    REVIEW_NOT_FOUND = "review-not-found"
    REVIEW_CLEARED = "review-cleared"
    REVIEW_BUSY = "review-busy"
    REVIEW_NOT_WAITING = "review-not-waiting"
    REVIEW_NOT_COMPLETED = "review-not-completed"
    REVIEW_NOT_INTERMEDIATE = "review-not-intermediate"
    REVIEW_INTERRUPTED = "review-interrupted"
    REVIEW_OUTDATED = "review-outdated"
    MONTH_REVIEWED = "month-reviewed"
    DAILY_LIMIT = "daily-limit"
    INVALID_ANSWERS = "invalid-answers"
    NO_AGENTS = "no-agents"
    AGENT_NOT_CONFIGURED = "agent-not-configured"
    AGENT_UNUSABLE = "agent-unusable"
    AGENT_FAILED = "agent-failed"
    AGENT_STREAM_INCOMPLETE = "agent-stream-incomplete"
    INTERNAL_ERROR = "internal-error"


def error_payload(code: ErrorCode, message: str, **params: object) -> dict[str, Any]:
    """The message stays English for logs and curl users; the page translates the code and fills
    its text from the params, whose keys are camelCase."""
    return {"code": code, "params": params, "message": message}
