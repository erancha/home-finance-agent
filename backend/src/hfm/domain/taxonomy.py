"""The closed budget-category vocabulary shared with the card agents, and the lines the totals
count it in.

Core building blocks:
- TAXONOMY / require_category: the categories every row is labelled with
- CategoryGroups: categories the totals count as one line, kept apart everywhere else
- line_of: the line a category is counted in
"""
from __future__ import annotations

from collections.abc import Mapping

TAXONOMY: tuple[str, ...] = (
    "groceries", "dining", "transport", "utilities", "housing", "health", "insurance", "education",
    "shopping", "entertainment", "travel", "gifts", "other", "uncategorized",
)

UNCATEGORIZED = "uncategorized"


def require_category(value: str) -> str:
    if value not in TAXONOMY:
        raise ValueError(
            f"'{value}' is not a budget category; expected one of {', '.join(TAXONOMY)}"
        )
    return value


CategoryGroups = Mapping[str, tuple[str, ...]]
"""A group's key to the categories the totals count as one line under it; a category in no group
is a line of its own. Groups are this agent's own: the card agents label rows by category."""


def line_of(category: str, groups: CategoryGroups) -> str:
    return next((key for key, members in groups.items() if category in members), category)

