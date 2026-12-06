"""The prompts that ask the language model to narrate a finished review in the person's language,
and the service that writes and translates its report through the person's report memory.

Core building blocks:
- report_prompt: the review's totals as a table with English keys, naming no language; the key
  each of its texts is remembered under
- written_prompt, translation_prompt: the English instructions that write the report in a
  language, or translate a written one into the other
- Reports: the writer, the report memory and the names a person reads categories by

Every instruction is English; only one line names the language the model answers in.
"""
from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from hfm.application.reconcile import grouped_totals
from hfm.domain.models import CategoryTotal, Language
from hfm.domain.taxonomy import CategoryGroups
from hfm.ports import ReportMemory, ReportWriter

INSTRUCTION = (
    "Write 3-5 sentences for a household reviewing its month. Mention every category marked "
    "OVER by name. Use only the numbers in the table above; do not invent numbers."
)

LANGUAGE_NAMES: Mapping[Language, str] = {"he": "Hebrew", "en": "English"}


def whole_text(amount: Decimal) -> str:
    """An amount rounded to whole units with thousands separators, as the page shows it; the
    model quotes the table, so the report reads the same way."""
    return f"{amount.quantize(Decimal(1), rounding=ROUND_HALF_UP):,}"


def report_prompt(
    month: str,
    currency: str,
    totals: list[CategoryTotal],
    transaction_count: int,
    skipped: Sequence[str],
) -> str:
    rows = [
        f"{t.category} | {whole_text(t.spent)} | "
        f"{'no limit' if t.limit is None else whole_text(t.limit)} | "
        f"{'OVER' if t.over else 'ok'}"
        for t in totals
    ]
    instruction = INSTRUCTION
    if skipped:
        instruction += (
            f" The following card agents were skipped and their spend is missing: "
            f"{', '.join(skipped)}; say so plainly in the first sentence."
        )
    return "\n".join([
        f"Budget review for {month}: {transaction_count} transactions, amounts in {currency}.",
        "",
        "category | spent | limit | status",
        *rows,
        "",
        instruction,
    ])


def _name_list(names: Mapping[str, str]) -> str:
    return ", ".join(f"{key} = {name}" for key, name in names.items())


def written_prompt(base: str, language: Language, names: Mapping[str, str]) -> str:
    """The base prompt with the language to write in; a Hebrew report gets the Hebrew category
    names, which the model would otherwise make up."""
    lines = [base]
    if language == "he":
        lines.append(f"Category names in Hebrew: {_name_list(names)}.")
    lines.append(f"Write the report in {LANGUAGE_NAMES[language]}.")
    return "\n".join(lines)


def translation_prompt(report: str, language: Language, names: Mapping[str, str]) -> str:
    """Asks for the written report in the other language, saying the same thing."""
    instruction = (
        f"Translate the household budget report below into {LANGUAGE_NAMES[language]}. Keep "
        "every number exactly as written and every category the report names, calling the "
        f"categories by these names: {_name_list(names)}. Answer with the translated report only."
    )
    return f"{instruction}\n\n{report}"


@dataclass(frozen=True)
class Reports:
    """Each text the model writes or translates is remembered under the person, the review's
    language-free prompt and the text's language, so a review read again in a language asks
    the model nothing."""

    writer: ReportWriter
    memory: ReportMemory
    currency: str
    names: Mapping[Language, Mapping[str, str]]
    """Language to category or group key to the name a person reads it by."""
    groups: CategoryGroups
    """The report reads the totals as the page shows them, a group's categories as one line."""

    def prompt(self, review: Mapping[str, Any]) -> str:
        """The report prompt of a review's state, the one key its texts are remembered under in
        the graph that writes them and the runner that translates them."""
        return report_prompt(
            review["month"],
            self.currency,
            grouped_totals(review["totals"], self.groups),
            len(review["transactions"]),
            list(review["skipped"]),
        )

    async def written(
        self,
        user_id: str,
        month: str,
        prompt: str,
        language: Language,
        on_writing: Callable[[], Awaitable[None]],
    ) -> str:
        """The report of the prompt in the language; on_writing runs before the model is asked,
        only when the memory holds no text."""
        text = await self.memory.lookup(user_id, prompt, language)
        if text is None:
            await on_writing()
            text = await self.writer.write(written_prompt(prompt, language, self.names[language]))
            await self.memory.remember(user_id, month, prompt, language, text)
        return text

    async def translated(
        self, user_id: str, month: str, prompt: str, report: str, language: Language
    ) -> str:
        """The report, written for the prompt in another language, in this one."""
        text = await self.memory.lookup(user_id, prompt, language)
        if text is None:
            text = await self.writer.write(
                translation_prompt(report, language, self.names[language])
            )
            await self.memory.remember(user_id, month, prompt, language, text)
        return text
