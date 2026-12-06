from datetime import UTC, datetime, timedelta

import pytest

from hfm.domain.models import Review, ReviewStatus
from hfm.platform.api.auth import COOKIE
from hfm.platform.review_runner import DAILY_REVIEW_LIMIT
from tests.builders import make_tx
from tests.platform.conftest import NewApi
from tests.platform.support import (
    CATEGORY_QUESTION,
    COMPLETED,
    DANA,
    GROCERIES,
    MONTH,
    NEEDS_CODE,
    NOAM_TOKEN,
    OTHER_MONTH,
    REMOTE_QUESTION,
    REPORT,
    UNKNOWN_KEY,
    UNKNOWN_MERCHANT,
    UNKNOWN_MERCHANT_AND_CODE,
    batch,
    scripted,
    start_body,
)


def test_start_returns_202_with_the_review_id(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT))
    review_id = api.start()

    body = api.client.get(f"/api/reviews/{review_id}").json()
    assert body["id"] == review_id
    assert body["month"] == MONTH
    assert body["status"] == "waiting"
    assert "createdAt" in body
    assert [q["id"] for q in body["questions"]] == [CATEGORY_QUESTION]
    assert body["report"] is None


@pytest.mark.parametrize("month", ["2026-13", "2026-9", "September", ""])
def test_start_rejects_a_malformed_month(new_api: NewApi, month: str) -> None:
    api = new_api(scripted())
    assert api.client.post("/api/reviews", json=start_body(month)).status_code == 422


def test_unknown_review_is_404(new_api: NewApi) -> None:
    api = new_api(scripted())
    assert api.client.get("/api/reviews/missing").status_code == 404
    answered = api.client.post("/api/reviews/missing/answers", json={"answers": {}})
    assert answered.status_code == 404
    assert api.client.get("/api/reviews/missing/events").status_code == 404


def test_answering_a_review_that_is_not_waiting_is_409(new_api: NewApi) -> None:
    api = new_api(scripted())
    running = Review("r-running", DANA.id, MONTH, ReviewStatus.RUNNING, datetime.now(UTC))
    api.call(api.deps.reviews.add, running)

    response = api.client.post("/api/reviews/r-running/answers", json={"answers": {}})
    assert response.status_code == 409


def test_partial_answers_are_422_with_what_is_wrong(new_api: NewApi) -> None:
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
    assert api.client.get(f"/api/reviews/{review_id}").json()["status"] == "waiting"


def test_full_answers_are_204_and_complete_the_review(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT))
    review_id = api.start()

    response = api.client.post(
        f"/api/reviews/{review_id}/answers", json={"answers": {CATEGORY_QUESTION: "dining"}}
    )
    assert response.status_code == 204
    api.drain()

    body = api.client.get(f"/api/reviews/{review_id}").json()
    assert body["status"] == "completed"
    assert body["report"] == REPORT
    assert body["questions"] == []
    groceries = next(t for t in body["totals"] if t["category"] == "groceries")
    assert groceries == {
        "category": "groceries", "spent": "86.90", "limit": "500.00", "over": False,
    }


def test_recategorizing_is_204_for_a_completed_review_and_409_otherwise(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT))
    review_id = api.start()
    body = {"categories": {UNKNOWN_KEY: "health"}}

    assert api.client.post(f"/api/reviews/{review_id}/categories", json=body).status_code == 409
    api.client.post(f"/api/reviews/{review_id}/answers", json={"answers": {}})
    api.drain()

    assert api.client.post(f"/api/reviews/{review_id}/categories", json=body).status_code == 204
    api.drain()
    totals = api.client.get(f"/api/reviews/{review_id}").json()["totals"]
    assert {t["category"] for t in totals if t["spent"] != "0.00"} == {"groceries", "health"}


def test_rescanning_is_204_for_an_intermediate_review_and_409_otherwise(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), NEEDS_CODE], [batch(GROCERIES), COMPLETED]))
    review_id = api.start()
    url = f"/api/reviews/{review_id}/rescan"

    refused = api.client.post(url)
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "review-not-intermediate"
    api.client.post(f"/api/reviews/{review_id}/answers", json={"answers": {"remote:amex": "skip"}})
    api.drain()
    assert api.client.get(f"/api/reviews/{review_id}").json()["status"] == "intermediate"

    assert api.client.post(url).status_code == 204
    api.drain()
    assert api.client.get(f"/api/reviews/{review_id}").json()["status"] == "completed"
    assert api.client.post(url).status_code == 409


def test_recategorizing_with_no_categories_or_an_unknown_merchant_is_422(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT))
    review_id = api.start()
    api.client.post(f"/api/reviews/{review_id}/answers", json={"answers": {}})
    api.drain()
    url = f"/api/reviews/{review_id}/categories"

    assert api.client.post(url, json={"categories": {}}).status_code == 422
    unknown = api.client.post(url, json={"categories": {"nobody": "health"}})
    assert unknown.status_code == 422
    assert unknown.json()["detail"]["params"]["unknown"] == ["nobody"]


def test_starting_a_month_that_has_a_review_is_409_naming_it(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]))
    review_id = api.start()

    response = api.client.post("/api/reviews", json=start_body(MONTH))
    assert response.status_code == 409
    assert response.json()["detail"]["params"]["reviewId"] == review_id
    assert "clear it" in response.json()["detail"]["message"]


def test_a_cleared_review_is_404_and_its_month_starts_anew(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED], [batch(GROCERIES), COMPLETED]))
    cleared_id = api.start()

    assert api.client.delete(f"/api/reviews/{cleared_id}").status_code == 204
    assert api.client.get(f"/api/reviews/{cleared_id}").status_code == 404
    assert api.client.delete(f"/api/reviews/{cleared_id}").status_code == 404
    assert api.start() != cleared_id


def test_a_start_beyond_the_daily_limit_is_429_with_retry_after(new_api: NewApi) -> None:
    api = new_api(scripted())
    an_hour_ago = datetime.now(UTC) - timedelta(hours=1)
    for n in range(DAILY_REVIEW_LIMIT):
        review = Review(f"r-{n}", DANA.id, f"2025-0{n + 1}", ReviewStatus.FAILED, an_hour_ago)
        api.call(api.deps.reviews.add, review)

    response = api.client.post("/api/reviews", json=start_body(MONTH))
    assert response.status_code == 429
    assert 0 < int(response.headers["Retry-After"]) <= 23 * 3600


def test_the_month_route_names_its_review_and_the_starts_left(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]))
    review_id = api.start()

    body = api.client.get(f"/api/months/{MONTH}").json()
    assert body == {
        "month": MONTH,
        "review": {"id": review_id, "status": "completed"},
        "limit": DAILY_REVIEW_LIMIT,
        "startsLeft": DAILY_REVIEW_LIMIT - 1,
        "nextStart": None,
    }
    assert api.client.get("/api/months/2026-13").status_code == 422


def test_another_persons_review_is_404_and_their_month_is_free(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]))
    review_id = api.start()

    api.client.cookies.set(COOKIE, NOAM_TOKEN)
    assert api.client.get(f"/api/reviews/{review_id}").status_code == 404
    assert api.client.delete(f"/api/reviews/{review_id}").status_code == 404
    assert api.client.get(f"/api/reviews/{review_id}/events").status_code == 404
    assert api.client.get(f"/api/months/{MONTH}").json()["review"] is None


def test_the_expected_route_projects_the_earlier_months_standing_orders(new_api: NewApi) -> None:
    gym = make_tx(id="9", raw_merchant="וים קלאבס", category="health", standing_order=True)
    chosen = make_tx(
        id="8", raw_merchant="Bezeq", category="utilities", standing_order=True
    ).with_category("housing")
    api = new_api(scripted([batch(gym, chosen), COMPLETED], [batch(GROCERIES), COMPLETED]))
    api.start(OTHER_MONTH)
    review_id = api.start()

    body = api.client.get(f"/api/reviews/{review_id}/expected").json()

    assert body["basedOn"] == OTHER_MONTH
    assert [t["id"] for t in body["transactions"]] == ["expected-9", "expected-8"]
    assert body["categories"] == {"amex": {"expected-9": "health", "expected-8": "housing"}}
    assert body["chosen"] == {"amex": ["expected-8"]}
    assert {t["category"]: t["spent"] for t in body["totals"]} == {
        "groceries": "86.90", "housing": "86.90", "health": "86.90",
    }
    assert body["standingOrders"] == "173.80"


def test_the_expected_route_is_409_for_a_review_that_is_not_completed(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT))
    review_id = api.start()
    assert api.client.get(f"/api/reviews/{review_id}/expected").status_code == 409


def test_start_requires_a_language(new_api: NewApi) -> None:
    api = new_api(scripted())
    assert api.client.post("/api/reviews", json={"month": MONTH}).status_code == 422
    unknown = api.client.post("/api/reviews", json={"month": MONTH, "language": "fr"})
    assert unknown.status_code == 422


def test_the_report_route_answers_the_report_in_the_language(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]))
    review_id = api.start()

    response = api.client.post(f"/api/reviews/{review_id}/report", json={"language": "en"})

    assert response.status_code == 200
    assert response.json() == {"text": REPORT}
    assert api.client.post(f"/api/reviews/{review_id}/report", json={}).status_code == 422


def test_the_report_of_a_review_not_completed_is_409(new_api: NewApi) -> None:
    api = new_api(scripted(UNKNOWN_MERCHANT))
    review_id = api.start()

    response = api.client.post(f"/api/reviews/{review_id}/report", json={"language": "en"})

    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "review-not-completed"


class TranslationFails:
    """Writes the start report and fails every later call, as an unreachable model does."""

    def __init__(self) -> None:
        self.calls = 0

    async def write(self, prompt: str) -> str:
        self.calls += 1
        if self.calls > 1:
            raise ConnectionError("api.model.test refused the key sk-secret")
        return REPORT


def test_a_failed_translation_is_500_with_its_code(new_api: NewApi) -> None:
    api = new_api(scripted([batch(GROCERIES), COMPLETED]), TranslationFails())
    review_id = api.start()

    response = api.client.post(f"/api/reviews/{review_id}/report", json={"language": "en"})

    assert response.status_code == 500
    detail = response.json()["detail"]
    assert detail["code"] == "internal-error"
    assert "sk-secret" not in response.text


def test_the_report_of_a_review_without_a_language_is_409_review_outdated(
    new_api: NewApi,
) -> None:
    api = new_api(scripted())
    completed = Review("r-old", DANA.id, MONTH, ReviewStatus.COMPLETED, datetime.now(UTC))
    api.call(api.deps.reviews.add, completed)
    checkpoint = {"month": MONTH, "user_id": DANA.id, "report": REPORT, "totals": []}
    config = {"configurable": {"thread_id": "r-old"}}
    api.call(api.deps.graph.aupdate_state, config, checkpoint, "report")

    response = api.client.post("/api/reviews/r-old/report", json={"language": "en"})

    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "review-outdated"
