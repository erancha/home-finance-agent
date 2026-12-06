# API endpoints

This document details every route behind the entry points that
[Architecture](architecture.md#the-parts) summarizes: who may call it, what it takes and answers,
and its limits. The page reaches the `manager` replicas through the `edge` service over an HTTP
API and an event stream. The home finance agent serves no A2A endpoint: it is the A2A client of
the card agents, and the calls it makes to them are in [A2A contract](a2a-contract.md). The review
runs a route starts are workers ([Workers' responsibilities and flows](workers.md)).

## Manager HTTP API (`manager` service)

FastAPI in `backend/src/hfm/platform/` (`app.py` and the routers under `api/`). Every route under
`/api/` other than `GET /api/auth/config`, `POST /api/auth/session` and `DELETE /api/auth/session`
needs the sign-in cookie, answers 401 without a valid one, and acts only for the signed-in person
([Sign-in](sign-in.md#where-it-lives-in-the-code)). The review routes share their errors: 404 for
a review the person does not hold, cleared ones included; 409 when the review's status does not
allow the request, or when the month already has a standing review, whose id the body names; 422
for an answer set the runner refuses, with the `missing`, `unknown` and `invalid` question ids;
429 once the day's starts are used, with the time to wait in `Retry-After`. Every error the
manager raises answers `{"detail": {"code", "params", "message"}}`, described in
[Error codes](#error-codes); FastAPI's own 422 for a malformed request body answers a list of
validation errors as its `detail` instead.

Money travels as a decimal string with two places, and totals are computed on exact values before
it is formatted. The page and the report prompt both show whole amounts with thousands separators.

### Sign-in

- `GET /api/auth/config` — the public Google client id, for the page; no cookie needed.
- `POST /api/auth/session` — takes the Google ID token as `credential`, verifies it and sets the
  sign-in cookie; answers the person's id, email and name.
- `GET /api/auth/me` — the signed-in person.
- `DELETE /api/auth/session` — signs out by clearing the cookie (204).

### Card agents

- `GET /api/agents` — the names of the connected card agents, in registry order, so the page can
  say none is connected before a review starts.

### Reviews

- `POST /api/reviews` — takes `month` and `language` (`he` or `en`, the language the report is
  written in), starts a review of the month and answers its id (202); refused when the month has
  a standing review or the day's starts are used.
- `GET /api/reviews/{review_id}` — the review's month, status, open questions, totals and report.
- `GET /api/months/{month}` — the month's standing review, if any, and whether a start is allowed
  now.
- `DELETE /api/reviews/{review_id}` — clears a review that is not running, freeing its month
  (204).
- `POST /api/reviews/{review_id}/answers` — answers a waiting review's questions (204).
- `POST /api/reviews/{review_id}/categories` — chooses categories for merchants of a finished
  (completed or intermediate) review, which reruns its totals and report (204).
- `POST /api/reviews/{review_id}/rescan` — fetches the skipped cards of an intermediate review
  again, each in a new task, then reruns its totals and report (204). A card still without its
  statement asks again as on a first fetch; the review stays intermediate while any card is
  skipped and becomes completed when none is. It spends none of the day's starts. 409
  `review-not-intermediate` for any other review.
- `POST /api/reviews/{review_id}/report` — takes `language` and answers a finished review's
  report in it as `{"text"}`. In the review's start language it is the report the review wrote;
  in the other, that report translated by the model on the first request and remembered, so a
  later switch asks no model. 409 `review-not-completed` for an unfinished review, 409
  `review-outdated` for one whose checkpoint holds no language; 500 `internal-error` when the
  translation fails.
- `GET /api/reviews/{review_id}/expected` — the charges a finished review's month still expects,
  projected from the latest earlier month whose review is completed.

### Event stream

- `GET /api/reviews/{review_id}/events` — the review's event log replayed, then live events, as
  server-sent events ([Events and the live stream](architecture/events.md#the-stream)).

### Probes and the page

- `GET /health` — answers while the process runs. The `manager` service's healthcheck calls it
  in each replica, the `edge` service's calls it through nginx, and `deploy.sh` returns once it
  answers through the edge.
- `GET /ready` — also needs the database to answer; 503 when it does not.

The built page is served at `/`, the same origin as the API, behind every route above.

## Error codes

Every error the manager sends carries a stable `code` that the page translates, `params` that fill
the translated text (camelCase keys), and an English `message` for logs and curl users. The same
shape is the `detail` of every 401, 404, 409, 422 and 429 the manager raises, of the report route's
500, and the data of a `review.failed` event, so a failure reads alike whether a request or a run
raised it. Codes are listed in `backend/src/hfm/domain/error_codes.py`, and a test fails when one is
missing here. The page words each code as `errors.<code>` in both locale files, fills it from the
params, and words a FastAPI request-validation 422 (a list `detail`) or an answer without a code as
its own `request-invalid` and `unknown` entries. A second test keeps the list of codes the page
tests read, `frontend/src/api/errorCodes.json`, equal to the enum.

- `not-signed-in` — 401; the request has no sign-in cookie.
- `sign-in-expired` — 401; the ID token has expired.
- `sign-in-invalid` — 401; the token is forged, for another application or from another issuer.
- `review-not-found` — 404; the review is unknown or another person's.
- `review-cleared` — 404; the review was cleared.
- `review-busy` — 409; a run of the review is in flight or still running.
- `review-not-waiting` — 409; the request answers a review that is not waiting for answers.
- `review-not-completed` — 409; the request needs a finished (completed or intermediate) review.
- `review-not-intermediate` — 409; the request rescans a review that has no skipped card.
- `month-reviewed` — 409; the month has a standing review. Params: `month`, `reviewId`.
- `daily-limit` — 429; the day's starts are used. Params: `limit`, `nextStart` (ISO 8601, UTC).
- `invalid-answers` — 422; the answer set is refused. Params: `missing` and `unknown` (question
  ids), `invalid` (question id to reason).
- `no-agents` — `review.failed`; no card agent is connected.
- `agent-not-configured` — `review.failed`; a paused review's card agent left the registry.
  Params: `agent`.
- `agent-unusable` — `review.failed`; the card agent is unreachable or breaks the contract.
  Params: `agent`.
- `agent-failed` — `review.failed`; the card agent's task failed. Params: `agent`.
- `agent-stream-incomplete` — `review.failed`; the card agent's stream ended without completing
  or asking for input. Params: `agent`.
- `review-interrupted` — `review.failed`; a server restart interrupted the run.
- `review-outdated` — `review.failed`, or 409 from the report route; the review's checkpoint
  holds no language to report in, and gets one only when the review is cleared and started
  again.
- `internal-error` — `review.failed`, or 500 from the report route; an unexpected error, whose
  detail is only in the server log.
