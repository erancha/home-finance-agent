# The playable demo

This document details the demo that the [README](../README.md) links and
[Architecture](architecture.md#codebase-structure) places: how the page replays a recorded review
over a server that runs inside the page, how the run is recorded, and how it is published. What a
visitor sees is in [Features](features.md#the-playable-demo).

**Contents:** [How the page is built](#how-the-page-is-built) · [The parts](#the-parts) ·
[The run](#the-run) · [The fixture](#the-fixture) · [Hosting](#hosting)

## How the page is built

`frontend/demo.html` is a second input of the Vite build, with the entry `src/demo/main.tsx`. It
renders the app's own `<App />` over a stand-in server that answers what the app asks from one
recorded run and pushes the review's events as the backend's stream does. A player then clicks and
chooses on the real screens, act by act; the card agents' statements pages are drawn by the demo
beside the app ([ADR 0009](adr/0009-demo-over-a-stand-in-server.md)).

```mermaid
flowchart LR
  P[Player<br/>four acts] -->|clicks, choices| APP[The real app]
  P -->|uploads| AG[Card agent pages<br/>drawn by the demo]
  APP -->|fetch, EventSource| SRV[Stand-in server<br/>in the page]
  F[(fixture.json<br/>one recorded run)] --> SRV
  SRV -->|answers and events| APP
```

## The parts

All under `frontend/src/demo/`.

- **Stand-in server** (`server.ts`): installed over `fetch` and `EventSource`. The run is a fixed
  sequence of writes; a write equal to the run's next one (key order aside) is accepted, answered
  as the backend answered it, and its events arrive one at a time on the demo clock. Reads answer
  with the recording at that point. A write the run does not hold answers 409 and the page says
  it is not available in the demo; a read with no route throws, so the replay test fails.
- **Player** (`player.ts`, `acts.ts`, `dom.ts`): each act is a list of steps that find controls by
  their visible Hebrew name or label, as a person does, so a renamed control fails the replay test.
  A yellow disc closes in on a control and fades as the click lands, the way a screen recording
  marks a tap. The merchants asked about, the categories chosen and the row recategorized come
  from the fixture's writes.
- **Clock** (`clock.ts`, `pace.ts`): the demo's own time, which pauses and runs at 1× or 2×,
  starting at 2×.
- **Drawn pages** (`CardAgentPage.tsx`, `StatementPreview.tsx`, `DemoCards.tsx`): a card agent's
  statements page (a file picker, an upload button, the statements it holds), a generic sample
  statement built from the agent's rows, and the plain cards for Google's sign-in, the card's
  website and the days that pass. None carries a card provider's design.
- **Page** (`DemoApp.tsx`, `PlaybackBar.tsx`, `timeline.ts`, `tapToPause.tsx`, `strings.ts`): the bar
  with the act playing and the time played of the run's expected length, the hold on the stage's
  clicks and keys while the run plays, and the pause and resume by a click on the stage or the
  space bar. Every act opens in Hebrew.

## The run

1. **Start.** The person signs in and starts December 2026; both card agents answer that no
   statement covers the month.
2. **amex's statement.** A card shows where the file comes from beside a sample statement; amex's
   page opens beside the review and the PDF is uploaded. "Skip cal" continues amex and skips cal.
3. **Working with amex.** The person places amex's one unsure merchant; the review ends
   intermediate, with cal's expected charges ticked. The standing orders are listed, then the
   leisure line, and a restaurant charge that bought groceries moves to groceries, whose line then
   shows it.
4. **Three days later.** cal's statement is uploaded on its page; "Rescan skipped cards" brings
   cal's charges, the person places cal's two unsure merchants, and the review completes. The
   run ends on the month's totals, with the progress and the charges folded.

## The fixture

`src/demo/fixture.json` is written by `scripts/tools/demo-fixture.sh` from the local stack. It
reads the November and December 2026 reviews' rows and the merchant memory, then:

- scales every amount by one factor drawn between 0.55 and 0.85 and never stored, rounded down to
  whole shekels, the budget's limits by the same factor, so over and under stay as they were;
- names every merchant generically, by its category's noun and a Hebrew letter ("סופרמרקט ב",
  "מסעדה ג"), a chain or a public body as much as a local shop, one name per merchant;
- forgets the three merchants the run asks about, so the backend asks them;
- plays November, then the run above, through the backend's own API in-process over the test
  fakes, with a scripted card agent client, and saves the answers at each step.

Every event, total and expected charge is therefore what the backend computes for those rows. The
tool refuses to write a fixture that holds a merchant's own name or statement text, a value of
`params.sh` or `secrets.sh`, or a row that keeps its amount.

## Hosting

`.github/workflows/pages.yml` builds the frontend with the base path `/home-finance-agent/` on
every push to `main` and publishes the build to GitHub Pages, with `demo.html` as the site's front
page; the repository's Pages source is GitHub Actions. The stack serves the same `demo.html`
beside the app, at `http://localhost:8010/demo.html` on a workstation.
