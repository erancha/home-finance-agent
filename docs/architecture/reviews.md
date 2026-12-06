# Reviews

This document details the review graph that [Architecture](../architecture.md#reviews)
summarizes: how one review runs underneath the React page in the browser. A LangGraph graph does
the work, a runner around it owns the review's status, its limits and the person's answers, and an
HTTP API lets the page drive both. The runner is in
[Workers' responsibilities and flows](../workers.md#reviewrunner-runs), the HTTP API in
[API endpoints](../api.md#manager-http-api-manager-service), and the event stream the page
renders from in [events.md](events.md).

## The graph

The review is a LangGraph state machine whose state is saved to Postgres after every step. The
review id is also the graph's thread id, so one id names both the review row and its saved state.

```mermaid
flowchart TD
  S([start]) --> D[discover]
  S -->|finished review rerun with categories| C[recategorize]
  C --> Rep
  S -->|intermediate review rescanned| X[rescan]
  X -->|one Send per skipped agent| F
  D -->|one Send per agent| F[fetch_agent]
  F --> R[reconcile]
  R --> P[pose]
  P --> A[ask]
  A -.->|interrupt: wait for answers| H((you))
  H -.->|resume with answers| A
  A -->|one Send per agent answered continue| F
  A -->|nobody to fetch again| Rep[report]
  Rep --> E([end])
```

| Step | Does |
|---|---|
| `discover` | Reads each connected card agent's Agent Card and checks it offers the contract; an unusable agent fails the review. |
| `fetch_agent` | Streams one agent's month, or continues its paused task, and collects the rows and any request for the person; a fetch that completes takes its agent out of the skipped ones. |
| `reconcile` | Applies the person's merchant memory over the card agents' categories and computes the totals. |
| `pose` | Turns uncertain merchants and paused card agents into questions. |
| `ask` | Pauses until the answers arrive, then remembers the chosen categories. |
| `recategorize` | Applies categories chosen on a finished review, without fetching again. |
| `rescan` | Starts a rerun of an intermediate review that fetches only its skipped agents. |
| `report` | Has the model narrate the totals in the review's language, or reuses the text it wrote for the same totals in that language before. |

Two loops run through the graph. The human loop pauses at `ask` for as long as it takes. The fetch
loop returns to `fetch_agent` for every card agent whose question was answered "continue", and the
new rows go through `reconcile`, `pose` and `ask` again.

**Why the design looks like this:**

- **The number of fetches is data, not graph shape.** There is one fetch per connected card agent at
  the start, then one per agent answered "continue". LangGraph's `Send` runs exactly those fetches
  in parallel, and each shared state key has a merge rule, so a row resent after a "continue" is
  counted once.
- **A paused review holds no process.** It is a saved state in Postgres, so the answer may come
  hours later, after a restart, or to another replica.
- **Asking is split from posing.** On resume LangGraph reruns the interrupted step from its first
  line. `pose` emits and saves the questions, and `ask` only reads them and pauses, so a resume
  never emits a question twice.
- **The checkpoint holds no secret.** The state names card agents only; each fetch looks up the
  agent's URL and secret when it runs, and the person's token reaches the call outside the state
  ([sign-in.md](../sign-in.md)). A paused review whose card agent has since been disconnected fails
  naming it when it resumes.
- **Checkpointed types are an allow-list.** LangGraph rebuilds only the domain types the review
  declares, in strict mode, and the tests fail on any checkpoint warning.
- **Numbers never come from the model.** Totals, limits and overruns are computed in code with
  exact decimals; the model receives them as a table and returns prose that is shown as is.

**A card agent's task state drives the fetch,** never the stream's final flag. Working states are
shown as progress. Input required becomes a question for the person, most often a statement not
loaded yet, with a link to the card agent's page. Auth required becomes a "sign in again and
continue" question. Completed ends the fetch, and failed, canceled or rejected fails the review with
the card agent's text. The full contract is in [a2a-contract.md](../a2a-contract.md).

**"Continue" and "skip".** "Continue" resumes the same A2A task on the card agent, which either
completes the month or asks again. "Skip" leaves that card agent out: the review totals what it has
and the report says plainly that the agent's spend is missing. A mid-month review needs skip, since
the month's statement does not exist yet, and "Include expected charges" then fills in the skipped
agent's recurring charges from an earlier month.

**A review with a skipped card stays open.** It ends `intermediate` rather than `completed`, and a
rescan runs it again through the `rescan` step, which fetches each skipped agent in a new task: the
task a skip left waiting may have expired on the agent's side by the time the statement is
loaded. An agent that now completes adds its rows, which take the place of its expected charges,
and leaves the skipped ones. One that still lacks the statement asks again, and "skip" keeps it
skipped. The totals and the report are redone, and the review ends `completed` once no agent is
left skipped. A rescan spends none of the day's starts.
