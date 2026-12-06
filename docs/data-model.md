# Data model

This document details the storage that [Architecture](architecture.md#storage) summarizes: every
table of the agent's Postgres, its keys and what it holds, and the two memories kept per person.

One Postgres database holds everything the home finance agent keeps: its own tables, and
LangGraph's checkpoints of each review's graph. Reviews and both memories carry the person's
Google account id, and events and checkpoints hang off a review, so each person's data is kept
apart by that one id.

## This agent's tables

```mermaid
erDiagram
  reviews {
    text id PK "the graph's thread id"
    text user_id "the person: Google account id"
    text month "YYYY-MM"
    text status "running, waiting, intermediate, completed, failed"
    timestamptz created_at
    timestamptz cleared_at "null while standing; unique (user_id, month) among those"
  }
  review_events {
    text review_id PK, FK
    int seq PK "per-review sequence number"
    text type "agent.status, review.totals, ..."
    jsonb data
    timestamptz created_at
  }
  merchant_memory {
    text user_id PK "the person"
    text merchant_key PK "normalised merchant text"
    text category
    timestamptz updated_at
  }
  report_memory {
    text user_id PK "the person"
    text prompt_digest PK "SHA-256 of the prompt"
    text language PK "he or en, the text's language"
    text month
    text prompt
    text text "what the model wrote"
    timestamptz written_at
  }
  reviews ||--o{ review_events : "logs"
```

The migrations create these tables, move remembered categories onto the current category list,
and mark `intermediate` every completed review whose latest totals skip a card agent. A review's
events are keyed by the review and a per-review sequence number. The two memories belong to a
person, not to a review, so they outlive the review that wrote them. A unique index keeps one
standing review per person and month.

## LangGraph's checkpoints

```mermaid
erDiagram
  checkpoints {
    text thread_id PK "= reviews.id"
    text checkpoint_ns PK
    text checkpoint_id PK
    text parent_checkpoint_id
    jsonb checkpoint
    jsonb metadata
  }
  checkpoint_blobs {
    text thread_id PK
    text checkpoint_ns PK
    text channel PK "a state key"
    text version PK
    bytea blob
  }
  checkpoint_writes {
    text thread_id PK
    text checkpoint_ns PK
    text checkpoint_id PK
    text task_id PK
    int idx PK
    bytea blob
  }
  checkpoints ||..o{ checkpoint_blobs : "thread id"
  checkpoints ||..o{ checkpoint_writes : "checkpoint id"
```

This is LangGraph's own schema, the same in any LangGraph app on Postgres. The migration run creates
it, never the agent at startup, so replicas booting together do not race to create it. The thread
id is the review id, so a review's saved state, and through the review row its owner, is found
without a foreign key.

## The two memories

**Merchant memory** holds the category a person chose for a merchant, and it outranks any card
agent's category in every later review. A second review of the same month therefore asks nothing,
which is why the end-to-end test needs a fresh database. Merchants are matched by a key of the
home finance agent's own: the merchant text in lower case, without company suffixes or trailing
numbers, so no card agent has to share the rule.

**Report memory** holds each report prompt of a person's recent reviews with the text the model
wrote for it, one row per language. The prompt is the table of totals and the instruction, naming
no language, so a review with the same totals, such as a repeated start or a category change
undone, shows the remembered text without a model call. A report is written in the review's start
language; reading it in the other language translates it once into a second row under the same
prompt, so switching back and forth asks no model. The key covers the totals table and its
instruction only: a changed number, or a changed table or instruction in code, gets a new text,
while the line naming the language, the translation instruction and the category names in
`config/categories.json` are outside it, so a change to them reaches only texts not yet
remembered. Rows older than the retention period are forgotten when the person's next report
is written.

**Connections** are checked before use, so a database restart fails only the requests in flight
at that moment and the agent itself needs no restart.
