"""The category names file covers the taxonomy and its groups in both languages, and its loaders
refuse one that does not."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from hfm.adapters.config_files import load_category_groups, load_category_names
from hfm.domain.taxonomy import TAXONOMY

CATEGORIES_FILE = Path(__file__).parents[3] / "config" / "categories.json"


def test_file_covers_the_taxonomy_and_its_groups_exactly() -> None:
    keys = set(json.loads(CATEGORIES_FILE.read_text()))
    assert keys == set(TAXONOMY) | set(load_category_groups(CATEGORIES_FILE))


def test_the_file_groups_the_home_and_the_leisure_categories() -> None:
    assert load_category_groups(CATEGORIES_FILE) == {
        "home": ("housing", "utilities"),
        "leisure": ("dining", "entertainment"),
    }


def test_loader_refuses_a_category_in_two_groups(tmp_path: Path) -> None:
    document = json.loads(CATEGORIES_FILE.read_text())
    document["bills"] = {**document["home"], "members": ["utilities", "health"]}
    path = tmp_path / "categories.json"
    path.write_text(json.dumps(document))
    with pytest.raises(ValueError, match="'utilities' is in both group 'home' and 'bills'"):
        load_category_groups(path)


def test_loader_refuses_a_group_member_outside_the_taxonomy(tmp_path: Path) -> None:
    document = json.loads(CATEGORIES_FILE.read_text())
    document["home"]["members"] = ["housing", "rent"]
    path = tmp_path / "categories.json"
    path.write_text(json.dumps(document))
    with pytest.raises(ValueError, match="rent"):
        load_category_groups(path)


def test_every_entry_has_both_languages() -> None:
    for key, entry in json.loads(CATEGORIES_FILE.read_text()).items():
        for language in ("he", "en"):
            assert entry[language]["name"].strip(), f"{key} lacks a {language} name"
            assert entry[language]["description"].strip(), f"{key} lacks a {language} description"


def test_loader_returns_names_by_language() -> None:
    names = load_category_names(CATEGORIES_FILE)
    assert set(names) == {"he", "en"}
    assert names["en"]["groceries"] == "Groceries"
    assert set(names["he"]) == {*TAXONOMY, "home", "leisure"}
    assert names["he"]["home"] == "דיור וחשבונות הבית"


def test_loader_refuses_a_missing_key(tmp_path: Path) -> None:
    document = json.loads(CATEGORIES_FILE.read_text())
    del document["dining"]
    path = tmp_path / "categories.json"
    path.write_text(json.dumps(document))
    with pytest.raises(ValueError, match="dining"):
        load_category_names(path)


def test_loader_refuses_a_missing_name(tmp_path: Path) -> None:
    document = json.loads(CATEGORIES_FILE.read_text())
    del document["travel"]["he"]["name"]
    path = tmp_path / "categories.json"
    path.write_text(json.dumps(document))
    with pytest.raises(ValueError, match="travel"):
        load_category_names(path)
