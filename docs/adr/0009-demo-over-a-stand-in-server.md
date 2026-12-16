# 0009. A playable demo over a stand-in server, with drawn card agent pages

- Status: Accepted
- Date: 2026-12-16

## Context

The agent is not deployed, so a visitor sees a review only by cloning three repositories and
deploying them. field-service-management shows its app with a playable demo on GitHub Pages: the
app's own components over a server that runs inside the page. A review here needs the card agents
too, whose only screen is a page to upload the month's statement, and the statements of two cards
seldom arrive on the same day. The stored December 2026 review never paused for a statement.

## Decision

- A second page of the Vite build renders the real app over a stand-in server that answers from
  a recorded run, write by write, and a player clicks the real screens.
- The run is recorded by playing it through the backend's own API in-process over the test fakes,
  fed with the local stack's rows, anonymized, so the pause for a statement, the skip and the
  rescan days later are the backend's own behavior on those rows.
- Each card agent's page is drawn by the demo: a file picker, an upload button and a list. It
  carries no card provider's design, and neither card agent's repository changes.

## Consequences

- A change to a screen or a route fails the replay test, which plays the whole run under Vitest.
- A change to the review's events or totals shows after recording the fixture again.
- The drawn pages can drift from the card agents' own pages; their only function, choosing and
  uploading a file, is what the demo shows.
- Publishing needs the repository's Pages source set to GitHub Actions.
