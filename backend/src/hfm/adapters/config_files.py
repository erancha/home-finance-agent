"""Loads the card-agent registry, the monthly budget and the category names and groups from their
files."""
from __future__ import annotations

import json
from collections.abc import Mapping
from decimal import Decimal
from pathlib import Path
from typing import get_args
from urllib.parse import urlsplit

import yaml

from hfm.domain.models import AgentConfig, Budget, Language
from hfm.domain.taxonomy import TAXONOMY, CategoryGroups, require_category

REGISTRY_FILE_NAME = "card-agents.yaml"
"""The registry's file name in backend/; scripts/tools/add-card-agent.sh writes it."""

_LANGUAGES: tuple[Language, ...] = get_args(Language)

_FIELDS = ("name", "url", "browser_url", "shared_secret")


def load_card_agents(path: Path) -> dict[str, AgentConfig]:
    """Agent name to its config, in file order. No file, an empty file and an empty list all mean
    no card agents, a legal state; a bad entry is refused naming the entry and the field."""
    if not path.exists():
        return {}
    document = yaml.safe_load(path.read_text())
    if document is None:
        return {}
    entries = document["agents"] or []
    if not isinstance(entries, list):
        raise TypeError(f"{path}: agents must be a list, one entry per card agent")
    agents: dict[str, AgentConfig] = {}
    for position, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            raise TypeError(f"entry {position} in {path} must be a mapping of name, url, "
                             "browser_url and shared_secret")
        label = f"agent '{entry['name']}'" if entry.get("name") else f"entry {position}"
        for field in _FIELDS:
            if not isinstance(entry.get(field), str) or not entry[field].strip():
                raise ValueError(f"{label} in {path} lacks {field}")
        for field in ("url", "browser_url"):
            parts = urlsplit(entry[field])
            if parts.scheme not in ("http", "https") or not parts.netloc:
                raise ValueError(f"{label} in {path}: {field} must be an http(s) URL")
        name = entry["name"]
        if name in agents:
            raise ValueError(f"agent '{name}' is listed twice in {path}")
        agents[name] = AgentConfig(
            name=name, url=entry["url"], token=entry["shared_secret"],
            browser_url=entry["browser_url"],
        )
    return agents


def load_budget(path: Path) -> Budget:
    data = yaml.safe_load(path.read_text())
    limits = {require_category(c): Decimal(str(v)) for c, v in data["limits"].items()}
    return Budget(currency=data["currency"], limits=limits)


def load_category_groups(path: Path) -> CategoryGroups:
    """The entries of the categories file that list members are groups: each member a category,
    none in two groups, and the group's key no category."""
    groups: dict[str, tuple[str, ...]] = {}
    for key, entry in json.loads(path.read_text()).items():
        if "members" not in entry:
            continue
        if key in TAXONOMY:
            raise ValueError(f"{path}: group '{key}' has a category's key")
        members = tuple(require_category(m) for m in entry["members"])
        if len(members) < 2:
            raise ValueError(f"{path}: group '{key}' needs two categories or more")
        for member in members:
            other = next((g for g, ms in groups.items() if member in ms), None)
            if other is not None:
                raise ValueError(f"{path}: '{member}' is in both group '{other}' and '{key}'")
        groups[key] = members
    return groups


def load_category_names(path: Path) -> Mapping[Language, Mapping[str, str]]:
    """Language to category or group key to display name, from the file the frontend imports
    too."""
    document = json.loads(path.read_text())
    keys = (*TAXONOMY, *load_category_groups(path))
    if set(document) != set(keys):
        wrong = sorted(set(document) ^ set(keys))
        raise ValueError(f"{path}: categories differ from the taxonomy at {', '.join(wrong)}")
    names: dict[Language, dict[str, str]] = {language: {} for language in _LANGUAGES}
    for key in keys:
        for language in _LANGUAGES:
            name = document[key].get(language, {}).get("name")
            if not isinstance(name, str) or not name.strip():
                raise ValueError(f"{path}: category '{key}' lacks a {language} name")
            names[language][key] = name
    return names
