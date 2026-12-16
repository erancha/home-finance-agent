"""Records the playable demo's fixture: one December review, anonymized, as the backend plays it.

Core building blocks:
- read_stack: the November and December rows and the merchant memory, from the local stack
- anonymize: amounts scaled by one hidden factor, every merchant given a generic name
- play: the demo's run through the backend's own HTTP API, in-process over the test fakes,
  recording every answer the demo page asks for at each step
- leaks: the values that must never reach the fixture

Run by demo-fixture.sh with the backend's virtualenv, from backend/ so `tests` imports.
"""

from __future__ import annotations

import json
import math
import random
import subprocess
import sys
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "backend" / "src"))

from fastapi.testclient import TestClient
from hfm.adapters.a2a_client import parse_transaction
from hfm.adapters.config_files import load_budget
from hfm.domain.merchants import merchant_key
from hfm.domain.models import AgentConfig, Budget, TaskRef
from hfm.platform.api.auth import COOKIE
from hfm.platform.app import create_app
from hfm.platform.review_runner import ReviewRunner
from hfm.ports import (
    AgentEvent,
    AgentInfo,
    InputRequired,
    StatusEvent,
    TaskCompleted,
    TransactionsBatch,
)
from tests.fakes import InMemoryMerchantMemory, ScriptedCardAgentClient
from tests.platform.support import DANA, DANA_TOKEN, app_deps

NOVEMBER_REVIEW = "07faf675-9b2d-4907-91f1-5041a7cc40b9"
DECEMBER_REVIEW = "054a5c13-fc87-40ef-af7b-2f4151b6bef1"
NOVEMBER, DECEMBER = "2026-11", "2026-12"
AGENTS = ("amex", "cal")
FIXTURE = ROOT / "frontend" / "src" / "demo" / "fixture.json"
BUDGET_FILE = ROOT / "config" / "budget.yaml"
SETTINGS_FILES = [ROOT / "scripts" / "lib" / "params.sh", ROOT / "scripts" / "lib" / "secrets.sh"]

# A sample Google account, in the name Hebrew uses for a placeholder person.
DEMO_USER = {
    "id": "demo-household",
    "email": "israel.israeli@example.com",
    "name": "ישראל ישראלי",
}
STATEMENTS_PAGE = "/statements.html"
MISSING = "No statement covers 2026-12."
FACTOR_RANGE = (0.55, 0.85)

# The day the run is recorded on, and the day cal's statement arrives, three days later.
RECORDED_AT = datetime(2026, 12, 15, 13, 26, tzinfo=UTC)
LATER_AT = datetime(2026, 12, 18, 9, 10, tzinfo=UTC)
EVENT_GAP = timedelta(seconds=3)
# The person's time between one answer and the next: reading the screen, choosing.
THINKING = timedelta(minutes=1)

# A merchant's generic name: its category's noun and a Hebrew letter. A letter, not a number,
# since the merchant key drops trailing digits and would merge "חנות 1" with "חנות 2".
NOUNS = {
    "groceries": "סופרמרקט",
    "dining": "מסעדה",
    "transport": "חברת תחבורה",
    "utilities": "ספק שירות",
    "housing": "שירותי דיור",
    "home": "חנות לבית",
    "health": "מרפאה",
    "insurance": "חברת ביטוח",
    "education": "מוסד לימודים",
    "shopping": "חנות",
    "entertainment": "שירות בידור",
    "leisure": "מקום בילוי",
    "travel": "סוכנות נסיעות",
    "gifts": "חנות מתנות",
    "other": "בית עסק",
    "uncategorized": "בית עסק",
}
LETTERS = "אבגדהוזחטיכלמנסעפצקרשת"

# The merchants the run asks about, by their statement text before anonymizing: amex's in act 3,
# cal's in act 4, each with the category the person chooses.
ASKED = {"STICKIES": "shopping", "קשקשים סטוק": "shopping", "מאור 2001": "entertainment"}
# The merchant the person moves to another category in act 3: a 10bis charge that bought
# groceries.
RECATEGORIZED = ("תן ביס", "groceries")


@dataclass(frozen=True)
class StackData:
    november: dict[str, list[dict[str, Any]]]
    """Agent to its rows of the November review."""
    december: dict[str, list[list[dict[str, Any]]]]
    """Agent to its December batches, each a list of rows, in arrival order."""
    memory: dict[str, str]
    """Merchant key to the category the person chose."""


def read_stack() -> StackData:
    query = f"""
    select json_build_object(
      'batches', (select json_agg(json_build_object(
          'review', review_id, 'agent', data->>'agent', 'rows', data->'transactions')
          order by review_id, seq)
        from review_events
        where type = 'transactions.batch'
          and review_id in ('{NOVEMBER_REVIEW}', '{DECEMBER_REVIEW}')),
      'memory', (select json_object_agg(merchant_key, category) from merchant_memory
        where user_id = (select user_id from reviews where id = '{DECEMBER_REVIEW}')))
    """
    out = subprocess.run(
        [str(ROOT / "scripts" / "tools" / "sql-helper.sh"), "-At", "-c", query],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    raw = json.loads(out)
    november: dict[str, list[dict[str, Any]]] = {a: [] for a in AGENTS}
    december: dict[str, list[list[dict[str, Any]]]] = {a: [] for a in AGENTS}
    for batch in raw["batches"]:
        if batch["review"] == NOVEMBER_REVIEW:
            november[batch["agent"]].extend(batch["rows"])
        else:
            december[batch["agent"]].append(batch["rows"])
    return StackData(november, december, raw["memory"])


def draw_factor() -> float:
    return random.SystemRandom().uniform(*FACTOR_RANGE)


def scaled(amount: str, factor: float) -> str:
    """Rounded down to whole shekels, so a row of one shekel or more never keeps its amount."""
    return f"{max(1, math.floor(Decimal(amount) * Decimal(str(factor)))):d}.00"


def generic_names(data: StackData) -> dict[str, str]:
    """Merchant key to its generic name, lettered per noun in the order merchants first appear."""
    names: dict[str, str] = {}
    used: dict[str, int] = {}
    for row in _rows(data):
        key = merchant_key(row["rawMerchant"])
        if key in names:
            continue
        noun = NOUNS[row["category"]]
        names[key] = f"{noun} {LETTERS[used.get(noun, 0)]}"
        used[noun] = used.get(noun, 0) + 1
    return names


def anonymize_row(
    row: Mapping[str, Any], factor: float, names: Mapping[str, str]
) -> dict[str, Any]:
    out = dict(row)
    out["amount"] = scaled(row["amount"], factor)
    if row["originalAmount"] is not None:
        out["originalAmount"] = scaled(row["originalAmount"], factor)
    out["rawMerchant"] = out["merchant"] = names[merchant_key(row["rawMerchant"])]
    out.pop("merchantKey", None)
    return out


def anonymize_memory(memory: Mapping[str, str], names: Mapping[str, str]) -> dict[str, str]:
    """Keys follow the generic names; merchants outside the run's rows and the asked ones are
    forgotten, so the run asks about the latter as December's runs did."""
    asked = {merchant_key(raw) for raw in ASKED}
    return {merchant_key(names[k]): c for k, c in memory.items() if k in names and k not in asked}


def anonymize(data: StackData, factor: float, names: Mapping[str, str]) -> StackData:
    return StackData(
        {a: [anonymize_row(r, factor, names) for r in rows] for a, rows in data.november.items()},
        {
            a: [[anonymize_row(r, factor, names) for r in rows] for rows in batches]
            for a, batches in data.december.items()
        },
        anonymize_memory(data.memory, names),
    )


def scaled_budget(budget: Budget, factor: float) -> Budget:
    return Budget(
        budget.currency,
        {c: Decimal(scaled(str(limit), factor)) for c, limit in budget.limits.items()},
    )


def leaks(
    text: str, originals: StackData, anonymized: StackData, secrets: Iterable[str]
) -> list[str]:
    """What of the person's own data the fixture text still holds; empty when it is clean."""
    merchants = {r[field] for r in _rows(originals) for field in ("rawMerchant", "merchant")}
    found = [f"merchant {m!r}" for m in sorted(merchants) if m in text]
    found += ["a value of the settings files" for value in secrets if value and value in text]
    pairs = [
        *zip(_rows(originals), _rows(anonymized), strict=True),
    ]
    found += [
        f"row {old['agent']}/{old['id']} keeps its amount {old['amount']}"
        for old, new in pairs
        if Decimal(old["amount"]) == Decimal(new["amount"])
    ]
    return found


def _rows(data: StackData) -> list[dict[str, Any]]:
    rows = [r for a in AGENTS for r in data.november[a]]
    return rows + [r for a in AGENTS for batch in data.december[a] for r in batch]


def settings_values() -> list[str]:
    """The quoted values of params.sh and secrets.sh, which the fixture must never contain."""
    values: list[str] = []
    for path in SETTINGS_FILES:
        if not path.is_file():
            continue
        for line in path.read_text().splitlines():
            if line.startswith("export ") and "=" in line:
                value = line.split("=", 1)[1].strip().strip('"').strip("'")
                if len(value) >= 4:
                    values.append(value)
    return values


def _task(agent: str, n: int) -> TaskRef:
    return TaskRef(agent, f"{agent}-task-{n}", f"{agent}-context")


def _fetched(
    agent: str, month: str, batches: list[list[dict[str, Any]]], n: int
) -> list[AgentEvent]:
    return [
        StatusEvent(agent, "TASK_STATE_WORKING", f"Parsing statement for {month}"),
        *[
            TransactionsBatch(agent, month, tuple(parse_transaction(agent, r) for r in rows))
            for rows in batches
        ],
        StatusEvent(agent, "TASK_STATE_COMPLETED", None),
        TaskCompleted(agent, _task(agent, n)),
    ]


def _missing(agent: str) -> list[AgentEvent]:
    return [
        StatusEvent(agent, "TASK_STATE_SUBMITTED", None),
        StatusEvent(agent, "TASK_STATE_WORKING", f"Parsing statement for {DECEMBER}"),
        StatusEvent(agent, "TASK_STATE_INPUT_REQUIRED", MISSING),
        InputRequired(
            agent, _task(agent, 2), MISSING, "statement-missing", DECEMBER, STATEMENTS_PAGE
        ),
    ]


def agent_url(agent: str) -> str:
    return f"https://{agent}-agent.example"


class EventClock:
    """The events' time: three seconds apart, from the recorded day, or three days later."""

    def __init__(self) -> None:
        self._next = RECORDED_AT - timedelta(days=30)

    def at(self, moment: datetime) -> None:
        self._next = moment

    def wait(self, span: timedelta) -> None:
        self._next += span

    def __call__(self) -> datetime:
        now = self._next
        self._next += EVENT_GAP
        return now


def play(data: StackData, budget: Budget, names: Mapping[str, str]) -> dict[str, Any]:
    """The demo's run on the backend's own API; each step is a write and what followed it."""
    configs = {a: AgentConfig(a, agent_url(a), "demo", agent_url(a)) for a in AGENTS}
    infos = {a: AgentInfo(a, agent_url(a), True, ("monthly-transactions",)) for a in AGENTS}
    client = ScriptedCardAgentClient(
        infos,
        {
            "amex": [
                [
                    StatusEvent("amex", "TASK_STATE_SUBMITTED", None),
                    *_fetched("amex", NOVEMBER, [data.november["amex"]], 1),
                ],
                _missing("amex"),
                _fetched("amex", DECEMBER, data.december["amex"], 3),
            ],
            "cal": [
                [
                    StatusEvent("cal", "TASK_STATE_SUBMITTED", None),
                    *_fetched("cal", NOVEMBER, [data.november["cal"]], 1),
                ],
                _missing("cal"),
                [
                    StatusEvent("cal", "TASK_STATE_SUBMITTED", None),
                    *_fetched("cal", DECEMBER, data.december["cal"], 4),
                ],
            ],
        },
    )
    memory = InMemoryMerchantMemory()
    clock = EventClock()
    deps = app_deps(
        client,
        agents=configs,
        budget=budget,
        clock=clock,
        memory=memory,
        card_agents=AGENTS,
        write_report=False,
    )
    with TestClient(create_app(deps=deps)) as http:
        http.cookies.set(COOKIE, DANA_TOKEN)
        portal = http.portal
        assert portal is not None
        runner: ReviewRunner = http.app.state.runner  # type: ignore[attr-defined]
        for key, category in data.memory.items():
            portal.call(memory.remember, DANA.id, key, category)

        def ok(response: Any) -> Any:
            if response.status_code >= 300:
                raise SystemExit(f"{response.request.url}: {response.status_code} {response.text}")
            return None if response.status_code == 204 else response.json()

        # November, completed, the base of December's expected charges.
        november = ok(http.post("/api/reviews", json={"month": NOVEMBER, "language": "he"}))["id"]
        portal.call(runner.drain)
        status = ok(http.get(f"/api/reviews/{november}"))["status"]
        if status != "completed":
            raise SystemExit(f"November ended {status}, not completed: a merchant is unknown")

        steps: list[dict[str, Any]] = []
        seen = 0
        review_id: str | None = None

        def record(write: dict[str, Any] | None) -> None:
            nonlocal seen
            events: list[dict[str, Any]] = []
            if review_id is not None:
                stored = portal.call(deps.events.list, review_id, seen)
                events = [{"type": e.type, "data": e.data, "seq": s} for s, e in stored]
                seen = stored[-1][0] if stored else seen
            month = ok(http.get(f"/api/months/{DECEMBER}"))
            finished = month["review"] is not None and month["review"]["status"] in (
                "intermediate",
                "completed",
            )
            expected = ok(http.get(f"/api/reviews/{review_id}/expected")) if finished else None
            steps.append({"write": write, "events": events, "month": month, "expected": expected})

        def write(path: str, body: Any, at: datetime | None = None) -> Any:
            nonlocal review_id
            if at is None:
                clock.wait(THINKING)
            else:
                clock.at(at)
            response = http.post(path, json=body)
            answer = ok(response)
            portal.call(runner.drain)
            if review_id is None:
                review_id = answer["id"]
            record(
                {
                    "method": "POST",
                    "path": path,
                    "body": body,
                    "status": response.status_code,
                    "response": answer,
                }
            )
            return answer

        record(None)
        write("/api/reviews", {"month": DECEMBER, "language": "he"}, RECORDED_AT)
        base = f"/api/reviews/{review_id}"
        write(f"{base}/answers", {"answers": {"remote:amex": "continue", "remote:cal": "skip"}})
        questions = _posed(steps[-1]["events"])
        _expect_asked(questions, ["STICKIES"], names)
        write(f"{base}/answers", {"answers": _answers(questions, names)})
        raw, category = RECATEGORIZED
        write(f"{base}/categories", {"categories": {_generic_key(raw, names): category}})
        write(f"{base}/rescan", {}, LATER_AT)
        questions = _posed(steps[-1]["events"])
        _expect_asked(questions, ["קשקשים סטוק", "מאור 2001"], names)
        write(f"{base}/answers", {"answers": _answers(questions, names)})
        if steps[-1]["month"]["review"]["status"] != "completed":
            raise SystemExit("the run did not end completed")

    links = {a: f"{agent_url(a)}{STATEMENTS_PAGE}" for a in AGENTS}
    return {
        "recordedAt": RECORDED_AT.isoformat(),
        "laterAt": LATER_AT.isoformat(),
        "user": DEMO_USER,
        "authConfig": {"clientId": "demo-client"},
        "agents": list(AGENTS),
        "month": DECEMBER,
        "reviewId": review_id,
        "links": links,
        "statements": {
            a: {
                "fileName": f"{a}-statement-2026-12.pdf",
                "rows": [r for batch in data.december[a] for r in batch],
            }
            for a in AGENTS
        },
        "steps": steps,
    }


def _generic_key(raw: str, names: Mapping[str, str]) -> str:
    return merchant_key(names[merchant_key(raw)])


def _answers(questions: list[str], names: Mapping[str, str]) -> dict[str, str]:
    by_id = {f"cat:{_generic_key(raw, names)}": category for raw, category in ASKED.items()}
    return {q: by_id[q] for q in questions}


def _posed(events: list[dict[str, Any]]) -> list[str]:
    posed = [e for e in events if e["type"] == "review.question"]
    if not posed:
        raise SystemExit("the step posed no question")
    return [q["id"] for q in posed[-1]["data"]["questions"]]


def _expect_asked(questions: list[str], raws: list[str], names: Mapping[str, str]) -> None:
    wanted = sorted(f"cat:{_generic_key(raw, names)}" for raw in raws)
    if sorted(questions) != wanted:
        raise SystemExit(f"the run asked {questions}, not {wanted}")


def main() -> None:
    originals = read_stack()
    factor = draw_factor()
    names = generic_names(originals)
    data = anonymize(originals, factor, names)
    fixture = play(data, scaled_budget(load_budget(BUDGET_FILE), factor), names)
    text = json.dumps(fixture, ensure_ascii=False, indent=1) + "\n"
    found = leaks(text, originals, data, settings_values())
    if found:
        raise SystemExit("the fixture still holds private data: " + "; ".join(found))
    FIXTURE.write_text(text)
    print(f"wrote {FIXTURE.relative_to(ROOT)}: {len(fixture['steps'])} steps")


if __name__ == "__main__":
    main()
