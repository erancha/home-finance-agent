from decimal import Decimal

from hfm.application.report import Reports, report_prompt
from hfm.domain.models import CategoryTotal
from tests.fakes import FakeReportWriter, InMemoryReportMemory
from tests.platform.support import CATEGORY_GROUPS, category_names


def test_prompt_rows_show_whole_amounts_with_thousands_separators() -> None:
    totals = [
        CategoryTotal("housing", Decimal("3536.51"), Decimal(1500)),
        CategoryTotal("dining", Decimal("86.5"), Decimal(80)),
        CategoryTotal("other", Decimal("12.49"), None),
    ]

    prompt = report_prompt("2026-09", "ILS", totals, 3, [])

    assert "housing | 3,537 | 1,500 | OVER" in prompt.splitlines()
    assert "dining | 87 | 80 | OVER" in prompt.splitlines()
    assert "other | 12 | no limit | ok" in prompt.splitlines()


def test_the_prompt_reads_housing_and_utilities_as_one_line() -> None:
    reports = Reports(
        FakeReportWriter("text"), InMemoryReportMemory(), "ILS", category_names(), CATEGORY_GROUPS
    )
    review = {
        "month": "2026-12",
        "totals": [
            CategoryTotal("utilities", Decimal(2805), Decimal(4500)),
            CategoryTotal("housing", Decimal(2931), Decimal(3000)),
        ],
        "transactions": [],
        "skipped": [],
    }
    rows = reports.prompt(review).splitlines()
    assert "home | 5,736 | 7,500 | ok" in rows
    assert not any(row.startswith(("housing |", "utilities |")) for row in rows)
