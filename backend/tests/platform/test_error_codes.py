"""Every error the manager sends carries a stable code the page translates."""
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from hfm.domain.error_codes import ErrorCode
from hfm.domain.errors import InvalidTokenError
from hfm.domain.models import Review, ReviewStatus
from hfm.platform.api.auth import COOKIE
from hfm.platform.app import create_app
from hfm.platform.review_runner import DAILY_REVIEW_LIMIT, INTERRUPTED_MESSAGE
from tests.platform.conftest import Api, NewApi
from tests.platform.support import (
    CATEGORY_QUESTION,
    COMPLETED,
    DANA,
    DANA_TOKEN,
    GROCERIES,
    MONTH,
    REMOTE_QUESTION,
    UNKNOWN_KEY,
    UNKNOWN_MERCHANT_AND_CODE,
    BlockedCardClient,
    BrokenCardClient,
    UnusableCardClient,
    app_deps,
    batch,
    scripted,
    start_body,
)

API_DOC = Path(__file__).parents[3] / "docs/api.md"
ERROR_CODES_FIXTURE = Path(__file__).parents[3] / "frontend/src/api/errorCodes.json"


def failed_data(api: Api, review_id: str) -> dict[str, Any]:
    events = api.call(api.deps.events.list, review_id)
    event = events[-1][1]
    assert event.type == "review.failed"
    return dict(event.data)


def test_month_reviewed_answers_code_and_params(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]))
    review_id = api.start()

    response = api.client.post("/api/reviews", json=start_body(MONTH))
    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["code"] == "month-reviewed"
    assert detail["params"] == {"month": MONTH, "reviewId": review_id}
    assert "clear it" in detail["message"]


def test_daily_limit_answers_code(new_api: NewApi) -> None:
    api = new_api(scripted())
    an_hour_ago = datetime.now(UTC) - timedelta(hours=1)
    for n in range(DAILY_REVIEW_LIMIT):
        review = Review(f"r-{n}", DANA.id, f"2025-0{n + 1}", ReviewStatus.FAILED, an_hour_ago)
        api.call(api.deps.reviews.add, review)

    response = api.client.post("/api/reviews", json=start_body(MONTH))
    assert response.status_code == 429
    detail = response.json()["detail"]
    assert detail["code"] == "daily-limit"
    assert detail["params"]["limit"] == DAILY_REVIEW_LIMIT
    next_start = datetime.fromisoformat(detail["params"]["nextStart"])
    assert next_start > datetime.now(UTC)


def test_invalid_answers_answers_code(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT_AND_CODE))
    review_id = api.start()

    response = api.client.post(
        f"/api/reviews/{review_id}/answers",
        json={"answers": {CATEGORY_QUESTION: "not-a-category", "extra": "x"}},
    )
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "invalid-answers"
    assert detail["params"]["missing"] == [REMOTE_QUESTION]
    assert detail["params"]["unknown"] == ["extra"]
    assert CATEGORY_QUESTION in detail["params"]["invalid"]


def test_review_routes_answer_their_codes(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]))
    review_id = api.start()

    missing = api.client.get("/api/reviews/missing")
    assert missing.json()["detail"]["code"] == "review-not-found"
    api.client.delete(f"/api/reviews/{review_id}")
    cleared = api.client.get(f"/api/reviews/{review_id}")
    assert cleared.json()["detail"]["code"] == "review-cleared"


def test_conflicts_answer_review_not_waiting_or_review_not_completed(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT_AND_CODE))
    review_id = api.start()

    url = f"/api/reviews/{review_id}/categories"
    recategorize_early = api.client.post(url, json={"categories": {UNKNOWN_KEY: "health"}})
    assert recategorize_early.status_code == 409
    assert recategorize_early.json()["detail"]["code"] == "review-not-completed"
    running = Review("r-running", DANA.id, "2025-01", ReviewStatus.RUNNING, datetime.now(UTC))
    api.call(api.deps.reviews.add, running)
    not_waiting = api.client.post("/api/reviews/r-running/answers", json={"answers": {}})
    assert not_waiting.status_code == 409
    assert not_waiting.json()["detail"]["code"] == "review-not-waiting"


def test_unauthorized_answers_code() -> None:
    class ExpiredVerifier:
        def verify(self, token: str) -> Any:
            raise InvalidTokenError("the sign-in has expired", ErrorCode.SIGN_IN_EXPIRED)

    deps = app_deps(scripted())
    deps = replace(deps, verifier=ExpiredVerifier())
    with TestClient(create_app(deps=deps)) as client:
        signed_out = client.get("/api/auth/me")
        assert signed_out.status_code == 401
        assert signed_out.json()["detail"]["code"] == "not-signed-in"
        client.cookies.set(COOKIE, DANA_TOKEN)
        expired = client.get("/api/auth/me")
        assert expired.status_code == 401
        assert expired.json()["detail"]["code"] == "sign-in-expired"

    with TestClient(create_app(deps=app_deps(scripted()))) as client:
        client.cookies.set(COOKIE, "forged")
        assert client.get("/api/auth/me").json()["detail"]["code"] == "sign-in-invalid"


def test_unreachable_agent_fails_with_agent_unusable(new_api: NewApi) -> None:
    api = new_api(UnusableCardClient())
    review_id = api.start()

    data = failed_data(api, review_id)
    assert data["code"] == "agent-unusable"
    assert data["params"] == {"agent": "amex"}
    assert data["message"] == "amex does not advertise the skill"


def test_unexpected_error_fails_with_internal_error(new_api: NewApi) -> None:
    api = new_api(BrokenCardClient())
    review_id = api.start()

    data = failed_data(api, review_id)
    assert data["code"] == "internal-error"
    assert data["params"] == {}
    assert "10.0.0.5" not in data["message"]
    assert "ConnectionError" not in data["message"]


def test_every_error_code_is_documented() -> None:
    doc = API_DOC.read_text()
    assert [code for code in ErrorCode if f"`{code.value}`" not in doc] == []


def test_error_codes_fixture_matches_enum() -> None:
    assert json.loads(ERROR_CODES_FIXTURE.read_text()) == [code.value for code in ErrorCode]


def test_a_review_with_a_run_in_flight_answers_review_busy(new_api: NewApi) -> None:
    api = new_api(BlockedCardClient())
    started = api.client.post("/api/reviews", json=start_body(MONTH))
    review_id = started.json()["id"]

    answered = api.client.post(f"/api/reviews/{review_id}/answers", json={"answers": {}})
    assert answered.status_code == 409
    assert answered.json()["detail"]["code"] == "review-busy"


def test_a_review_interrupted_by_a_restart_fails_with_review_interrupted(new_api: NewApi) -> None:
    api = new_api(scripted())
    running = Review("r-running", DANA.id, "2025-01", ReviewStatus.RUNNING, datetime.now(UTC))
    api.call(api.deps.reviews.add, running)
    app = api.client.app
    assert isinstance(app, FastAPI)
    api.call(app.state.runner.fail_interrupted)

    data = failed_data(api, "r-running")
    assert data["code"] == "review-interrupted"
    assert data["params"] == {}
    assert data["message"] == INTERRUPTED_MESSAGE
