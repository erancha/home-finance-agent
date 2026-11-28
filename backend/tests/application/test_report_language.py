"""A review's report is written in its start language and translated once into the other."""

from __future__ import annotations

from collections.abc import AsyncIterator

import pytest

from hfm.application.user_token import with_user_token
from hfm.domain.error_codes import ErrorCode
from hfm.domain.errors import ReviewError
from hfm.domain.models import Language
from hfm.platform.review_runner import ReviewConflictError, ReviewRunner, failure_payload
from hfm.ports import AgentEvent
from tests.platform.support import (
    COMPLETED,
    DANA,
    DANA_TOKEN,
    GROCERIES,
    MONTH,
    UNKNOWN_MERCHANT,
    app_deps,
    batch,
    category_names,
    scripted,
)

COMPLETING = [batch(GROCERIES), COMPLETED]
"""One fetch that leaves nothing to ask, so the review completes."""


class NumberedWriter:
    """Answers each prompt with a text numbered by its call, so every model call is told apart."""

    def __init__(self) -> None:
        self.prompts: list[str] = []

    async def write(self, prompt: str) -> str:
        self.prompts.append(prompt)
        return f"text {len(self.prompts)}"


@pytest.fixture
async def writer() -> NumberedWriter:
    return NumberedWriter()


def new_runner(writer: NumberedWriter, fetch: list[AgentEvent]) -> ReviewRunner:
    deps = app_deps(scripted(fetch), writer=writer)
    return ReviewRunner(deps.graph, deps.reviews, deps.sink, deps.locks, deps.reports)


@pytest.fixture
async def runner(writer: NumberedWriter) -> AsyncIterator[ReviewRunner]:
    """A runner whose one review completes without asking anything."""
    runner = new_runner(writer, COMPLETING)
    yield runner
    await runner.aclose()


async def completed_review(runner: ReviewRunner, language: Language) -> str:
    review_id = await runner.start(DANA, MONTH, language, DANA_TOKEN)
    await runner.drain()
    return review_id


async def test_report_is_written_in_the_start_language(
    runner: ReviewRunner, writer: NumberedWriter
) -> None:
    await completed_review(runner, "he")

    [prompt] = writer.prompts
    assert prompt.endswith("\nWrite the report in Hebrew.")
    hebrew = category_names()["he"]
    assert f"groceries = {hebrew['groceries']}" in prompt


async def test_an_english_report_names_no_hebrew_categories(
    runner: ReviewRunner, writer: NumberedWriter
) -> None:
    await completed_review(runner, "en")

    [prompt] = writer.prompts
    assert prompt.endswith("\nWrite the report in English.")
    assert "Category names in Hebrew" not in prompt


async def test_switch_translates_once_then_reads_the_cache(
    runner: ReviewRunner, writer: NumberedWriter
) -> None:
    review_id = await completed_review(runner, "he")

    first = await runner.report(DANA, review_id, "en")
    second = await runner.report(DANA, review_id, "en")

    assert first == second == "text 2"
    assert len(writer.prompts) == 2
    translation = writer.prompts[1]
    assert "into English" in translation
    assert translation.endswith("\ntext 1")


async def test_switch_back_asks_no_model(runner: ReviewRunner, writer: NumberedWriter) -> None:
    review_id = await completed_review(runner, "he")
    await runner.report(DANA, review_id, "en")

    assert await runner.report(DANA, review_id, "he") == "text 1"
    assert len(writer.prompts) == 2


async def test_report_of_running_review_is_refused(writer: NumberedWriter) -> None:
    """A review waiting for answers is not completed either, and stays put while asked."""
    runner = new_runner(writer, UNKNOWN_MERCHANT)
    review_id = await runner.start(DANA, MONTH, "he", DANA_TOKEN)
    await runner.drain()

    with pytest.raises(ReviewConflictError) as refused:
        await runner.report(DANA, review_id, "en")

    assert refused.value.code == ErrorCode.REVIEW_NOT_COMPLETED
    await runner.aclose()


async def test_review_without_language_fails_visibly(writer: NumberedWriter) -> None:
    graph = app_deps(scripted(COMPLETING), writer=writer).graph
    config = {"configurable": {"thread_id": "r-no-language"}}

    with pytest.raises(ReviewError) as failed, with_user_token(DANA_TOKEN):
        await graph.ainvoke({"month": MONTH, "user_id": DANA.id}, config)

    assert failure_payload(failed.value)["code"] == ErrorCode.REVIEW_OUTDATED
    assert writer.prompts == []
