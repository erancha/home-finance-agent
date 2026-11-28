# Design patterns

This document details the shapes the code repeats behind
[Architecture](architecture.md#codebase-structure): how the backend package is layered, how
the layering is enforced and how the two languages are kept apart.

## Layers whose imports point inwards

One package, `hfm`, under `backend/src`, in layers:

| Layer | Holds | Modules |
|---|---|---|
| `domain` | Plain immutable values and the rules on them: transactions, budget, totals, questions, events, the category list, merchant keys, the signed-in person, errors. | `models`, `taxonomy`, `merchants`, `questions`, `events`, `errors` |
| `ports` | The interfaces the review needs from the outside world, as Python protocols, including the named locks every replica shares. | `card_agent`, `repositories`, `events`, `report`, `auth`, `locks` |
| `application` | The review itself: the graph, totals arithmetic, the charges a month in progress still expects, questions and answer checks, the report prompts and their translation, the event sink, the run-scoped user token. | `review_graph`, `reconcile`, `expected`, `questions`, `report`, `event_sink`, `user_token` |
| `adapters` | Port implementations: the A2A client, Postgres repositories and locks, the report writers, the Google token verifier, YAML config loading, the in-process and the Redis event bus. | `a2a_client`, `postgres/`, `report_writer`, `google_tokens`, `config_files`, `memory_bus`, `redis_bus` |
| `platform` | The running process: settings, logging, database engine, checkpointer, the review runner and the HTTP API. | `config`, `logging`, `db`, `checkpointer`, `review_runner`, `app`, `dependencies`, `api/` |

Imports point inwards only. `platform` may use everything; `application` uses `ports` and
`domain`; `ports` uses `domain`; `adapters` use `ports` and `domain` and never `application` or
`platform`. `domain`, `ports` and `application` import no framework, so the review's rules can be
tested on plain values and fakes. The one exception is LangGraph, which only the review graph may
import, because the graph is the review's orchestration.

These rules are import-linter contracts in `backend/pyproject.toml`, checked on every backend test
run.

## Codes on the wire, words on the page

The server never sends a sentence meant for the person. Every error is a stable code from
`backend/src/hfm/domain/error_codes.py` with parameters; a failed review's event carries the
same code and parameters. The page words them as `errors.<code>` in the current language, so a
switch rewords an error already shown. Each message the server sends beside the code is English,
for logs and curl users. A test keeps the page's list of codes,
`frontend/src/api/errorCodes.json`, equal to the enum ([Error codes](api.md#error-codes)).

The same split holds for the other states the page words: a card agent's pause reason, its task
state and its action buttons arrive as keys and are looked up in the locale files. The A2A
contract carries no language and stays English.

Two exceptions carry words on purpose. Category names and descriptions live in one file,
`config/categories.json`, because the backend needs them in the report prompt and the page in
its labels. The report is prose, so it is stored in the language it was written in, and the
other language is a translation made once and remembered
([Report memory](data-model.md#the-two-memories)).
