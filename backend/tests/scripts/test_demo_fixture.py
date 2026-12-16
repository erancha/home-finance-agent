"""demo-fixture.sh keeps the person's own data out of the demo's fixture."""

import importlib.util
import sys
from decimal import Decimal
from pathlib import Path
from typing import Any

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "tools" / "demo_fixture.py"
_spec = importlib.util.spec_from_file_location("demo_fixture", SCRIPT)
assert _spec is not None and _spec.loader is not None
demo_fixture = importlib.util.module_from_spec(_spec)
# Registered first: the module's dataclasses look themselves up in sys.modules.
sys.modules["demo_fixture"] = demo_fixture
_spec.loader.exec_module(demo_fixture)


def row(raw: str, amount: str, category: str = "groceries", **overrides: Any) -> dict[str, Any]:
    return {
        "id": "20261202-01", "agent": "cal", "rawMerchant": raw, "merchant": raw,
        "merchantKey": raw, "amount": amount, "originalAmount": None, "category": category,
        **overrides,
    }


def data(*rows: dict[str, Any], memory: dict[str, str] | None = None) -> Any:
    return demo_fixture.StackData(
        {"amex": [], "cal": []}, {"amex": [], "cal": [list(rows)]}, memory or {}
    )


def test_amounts_scale_down_to_whole_shekels_and_never_keep_their_value() -> None:
    assert demo_fixture.scaled("100.00", 0.6) == "60.00"
    assert demo_fixture.scaled("3.00", 0.85) == "2.00"
    assert demo_fixture.scaled("1.20", 0.55) == "1.00"


def test_every_merchant_gets_its_category_noun_and_a_letter_once_per_merchant() -> None:
    names = demo_fixture.generic_names(
        data(
            row("SHUFERSAL DEAL", "1"),
            row("NETFLIX.COM", "1", "entertainment"),
            row("Shufersal  Deal 123", "1"),
            row("סופר הנחלה", "1"),
        )
    )
    assert names == {
        "shufersal deal": "סופרמרקט א",
        "netflix.com": "שירות בידור א",
        "סופר הנחלה": "סופרמרקט ב",
    }


def test_generic_names_keep_distinct_merchant_keys() -> None:
    names = demo_fixture.generic_names(data(*(row(f"shop{i}x", "1") for i in range(12))))
    keys = {demo_fixture.merchant_key(n) for n in names.values()}
    assert len(keys) == 12


def test_a_row_takes_its_generic_name_and_loses_its_key() -> None:
    out = demo_fixture.anonymize_row(
        row("סופר הנחלה", "455.15"), 0.6, {"סופר הנחלה": "סופרמרקט א"}
    )
    assert (out["rawMerchant"], out["merchant"]) == ("סופרמרקט א", "סופרמרקט א")
    assert out["amount"] == "273.00"
    assert "merchantKey" not in out


def test_memory_follows_generic_names_and_forgets_asked_and_absent_merchants() -> None:
    memory = {"סופר הנחלה": "groceries", "stickies": "shopping", "elsewhere": "utilities"}
    names = {"סופר הנחלה": "סופרמרקט א", "stickies": "בית עסק א"}
    assert demo_fixture.anonymize_memory(memory, names) == {"סופרמרקט א": "groceries"}


def test_leaks_names_a_merchant_a_setting_and_a_kept_amount() -> None:
    originals = data(row("סופר הנחלה", "455.15"))
    kept = data(row("סופרמרקט א", "455.15"))
    text = '{"m": "סופר הנחלה", "e": "owner@private.example"}'
    found = demo_fixture.leaks(text, originals, kept, ["owner@private.example"])
    assert found == [
        "merchant 'סופר הנחלה'",
        "a value of the settings files",
        "row cal/20261202-01 keeps its amount 455.15",
    ]


def test_a_clean_fixture_has_no_leaks() -> None:
    originals = data(row("סופר הנחלה", "455.15"))
    clean = demo_fixture.anonymize(originals, 0.6, demo_fixture.generic_names(originals))
    assert Decimal(clean.december["cal"][0][0]["amount"]) == Decimal(273)
    assert demo_fixture.leaks('{"m": "סופרמרקט א"}', originals, clean, ["secret"]) == []
