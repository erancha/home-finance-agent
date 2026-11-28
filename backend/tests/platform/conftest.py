import logging
from collections.abc import Awaitable, Callable, Iterator
from contextlib import ExitStack
from typing import Any

import pytest
import structlog
from fastapi import FastAPI
from fastapi.testclient import TestClient

from hfm.adapters.model_costs import MODEL_CALL_LOGGER
from hfm.platform.api.auth import COOKIE
from hfm.platform.app import AppDeps, create_app
from hfm.platform.logging import UVICORN_LOGGERS
from hfm.platform.review_runner import ReviewRunner
from hfm.ports import CardAgentClient, ReportWriter
from tests.platform.support import DANA_TOKEN, MONTH, app_deps, start_body


@pytest.fixture
def restore_logging() -> Iterator[None]:
    """Undo configure_logging's process-wide changes so later tests see pytest's setup."""
    root = logging.getLogger()
    saved_handlers, saved_level = root.handlers[:], root.level
    touched = ["hfm.application.review_graph", MODEL_CALL_LOGGER, *UVICORN_LOGGERS]
    saved = {name: logging.getLogger(name) for name in touched}
    saved_state = {
        name: (lg.level, lg.handlers[:], lg.propagate, lg.filters[:]) for name, lg in saved.items()
    }
    yield
    root.handlers[:] = saved_handlers
    root.setLevel(saved_level)
    for name, (level, handlers, propagate, filters) in saved_state.items():
        logger = saved[name]
        logger.setLevel(level)
        logger.handlers[:] = handlers
        logger.propagate = propagate
        logger.filters[:] = filters
    structlog.reset_defaults()


class Api:
    """A TestClient over the app; background review runs are awaited through drain()."""

    def __init__(self, client: TestClient, deps: AppDeps) -> None:
        self.client = client
        self.deps = deps

    def call(self, fn: Callable[..., Awaitable[Any]], *args: Any) -> Any:
        """Run a coroutine on the app's event loop, where its background runs live."""
        assert self.client.portal is not None, "the client is entered, so its loop runs"
        return self.client.portal.call(fn, *args)

    def drain(self) -> None:
        app = self.client.app
        assert isinstance(app, FastAPI)
        runner: ReviewRunner = app.state.runner
        self.call(runner.drain)

    def start(self, month: str = MONTH) -> str:
        response = self.client.post("/api/reviews", json=start_body(month))
        assert response.status_code == 202
        review_id: str = response.json()["id"]
        self.drain()
        return review_id


NewApi = Callable[..., Api]


@pytest.fixture
def new_api() -> Iterator[NewApi]:
    """Entered clients keep one event loop and run the app's lifespan around the test."""
    with ExitStack() as stack:

        def build(card_client: CardAgentClient, writer: ReportWriter | None = None) -> Api:
            deps = app_deps(card_client, writer=writer)
            client = stack.enter_context(TestClient(create_app(deps=deps)))
            client.cookies.set(COOKIE, DANA_TOKEN)
            return Api(client, deps)

        yield build
