# Features

This document details what a person sees on the page that the [README](../README.md#overview)
summarizes, surface by surface. How the page is built is in
[Architecture](architecture.md); the routes it calls are in [API endpoints](api.md).

**Contents:** [Languages](#languages) · [Sign-in landing](#sign-in-landing) ·
[Top bar and menu](#top-bar-and-menu) · [Month picker](#month-picker) ·
[A review running](#a-review-running) · [A finished review](#a-finished-review) ·
[The playable demo](#the-playable-demo)

## Languages

The page opens in Hebrew, laid out right to left. A pair of joined buttons, EN and עב, switches
between Hebrew and English: under the links on the sign-in landing, and in the menu of the top bar
on a signed-in page. The choice is kept in the browser under `hfm.language`, so the next visit opens
in it. Switching changes `<html lang dir>`, the tab's title and the number and date formats, as well
as every text of the page.

- **Page texts** come from one locale file per language, `frontend/src/i18n/he.json` and
  `en.json`. A page text is never sent by the server.
- **Server errors** arrive as a code with parameters, and the page words the code in the current
  language ([Error codes](api.md#error-codes)). A failed review's message is worded the same way,
  so it follows a switch.
- **Category names and descriptions** come from `config/categories.json`, which the backend also
  reads for the report ([Configuration](architecture.md#configuration)). The
  description shows as a tooltip on a category in the totals.
- **Pause reasons, agent states and action buttons** of a card agent are worded from their keys,
  such as `statement-missing` or `TASK_STATE_WORKING`. A key the page has no wording for shows
  the agent's own text, a generic label for a state, and the action itself for a button.
- **The report** follows the page ([A finished review](#a-finished-review)).

Each card agent's own pages and answers keep their own language: no app sends its language to
another, and the [A2A contract](a2a-contract.md) is English only.

## Sign-in landing

A signed-out visitor sees one card: the product name, a tagline, a one-line pitch, three steps
(load your statements, pick a month and start, read the summary) and the "Sign in with Google"
button. A "More" toggle unfolds further details, and a "Why sign in with Google?" link explains
what the sign-in gives the app; opening it folds the details back. The same line ends with a
link to the [playable demo](demo.md), so a phone's first screen shows it; its hint gives the
demo's length at the double speed it starts at. On a browser's first visit the demo link flashes
before the sign-in button; on later visits the button flashes first. Under the card, links open
a WhatsApp message inviting a friend, in the page's language, with the app's address and the
demo's, and the source; the language switch sits under them. How the sign-in works is in
[Sign-in](sign-in.md).

## Top bar and menu

A signed-in page opens with a top bar, the same as RENTracker's and Summaries.AI's: the icon and
the app's name at one end, and at the other a button with the person's initial and name. The button
opens a menu under it, holding the person's name and email, the language switch and sign-out; a
press outside the menu, or Escape, closes it. The name is the one Google gives, or the email
when Google gives none.

## Month picker

The review page is two panels. The first runs the review: the month picker, the progress, the
questions and the skipped cards. The second holds what the review found: the expected charges, the
transactions, the totals and the report.

Under the top bar, the month picker heads the first panel. It lists the registered card agents, or
says that none is connected, and offers a billing month, which defaults to the current one and
lives in the URL's `month` parameter, so a reload or a shared link reopens it. A hint explains that
a billing month is the month the card is charged.

- "Start review" starts the review in the page's language; the report is written in it.
- A month holds one review until it is cleared: "Clear review" takes the place of "Start
  review" while the month has one, and is disabled while the review runs. Once the review
  stops, a note says that clearing it lets the month be reviewed again.
- Without a review, the note shows how many starts are left in 24 hours and, when none is, the
  time the next can start. Start is disabled while the day's starts are used or no card agent
  is connected.

## A review running

- **Progress** is an event feed, one timestamped line per event: an agent discovered, its task
  state, a batch of transactions, a question posed, totals updated, the summary being written, the
  report ready, the review's status. It stays open while the review runs, folds when it ends, and
  ends the last line with a spinner while the server is busy.
- **Questions** appear in a card when the review pauses. A merchant question lists its charges and
  offers a category to choose, or "Not sure", which keeps the card agent's guess. A card agent's
  question, such as a statement not loaded yet, links to that agent's statements page, where the
  person loads the file; one "continue" button then answers every such question. When the agent
  offers it, "skip" leaves that card out of the review and the report says its spend is missing.
  A question that asks for a new sign-in shows the Google button again.
- **A failure** shows as a line naming what failed, in the page's language.
- **The transactions** list, folded, grows as batches arrive; the first low-confidence row
  unfolds it once.

## A finished review

- **Expected charges.** While the review has skipped a card agent, an "Include expected charges"
  box adds the standing orders and installments that the latest earlier completed review says are
  still to come, and names the month they are projected from. It is ticked at first, since the
  skipped card's recurring charges would otherwise be missing, and it goes once a rescan brings
  every card agent's statement in. Ticking it unfolds the transactions; the tick it
  starts with leaves them folded. Expected rows are marked and are never recategorized, and while
  they are counted the report is dimmed, since it narrates the totals without them.
- **Rescanning skipped cards.** A review that skipped a card agent stays open: a notice under the
  progress names the skipped agents, and below it the page offers "Rescan skipped cards", which
  fetches only those agents again once their statements are loaded. A card that now has its
  statement adds its charges in place of its expected ones, and the totals and the report are
  redone; a card still without it asks again. The report shows only while the review is finished,
  so a rescan hides the old one until it writes the new one. The notice and the button are gone
  once no card is skipped.
- **Totals** are a pie of spending by category beside a table of spent against the budget, the
  share and the total. A slice of a tenth of the spend or more carries its percentage. Housing
  and utilities share one line, "Housing & bills", against their
  two budgets summed, and so do dining and entertainment, as "Leisure & dining"; the transactions
  keep each row's own category. Spent and budget sit on
  either side of an aligned slash, a non-zero spend is bold, and a line over its budget shows in
  red. A click anywhere on a line's row lists its transactions; the "Totals" heading, underlined
  meanwhile, lists them all again.
- **Transactions** are one table of every charge by purchase date, with its agent, merchant,
  amount, details (installment, abroad, standing order), category and the card agent's confidence.
  The details of an installment plan's last payment show in bold dark green, since that charge
  does not come back next month, and those of the payment before it in dark green.
  Pointing at a merchant listed in several rows highlights it in yellow in each of them.
  Choosing a category in the pie or the table, or the standing orders, lists only those rows
  and unfolds the list. "Standing orders only" filters likewise, and shows the standing-order
  spend beside it while the standing orders of every category are listed.
- **Recategorizing.** A category chosen in a row applies to every charge of that merchant and is
  remembered for later reviews. "Apply categories" sends the choices; the totals and the report
  are redone.
- **The report** is a few sentences on the totals against the budget. It is off: a review ends
  at its totals and the page shows no report, unless `WRITE_REPORT` of `stack-params.sh` is true.
  It is shown as the model wrote it while the page is in the review's start language. In the
  other language, a finished review's report is requested from the server, which translates it
  once and remembers it ([API endpoints](api.md#reviews)), and the page shows "Translating the
  report…" meanwhile. A switch back asks nothing, the answer being kept. A page reloaded does not
  know the start language, so it asks for the current one. A failed translation shows its error
  in place of the report.

## The playable demo

The demo page plays one December review on these screens with no backend, in Hebrew, and is
reached from the README and the landing page ([The playable demo](demo.md) has how it is built).
A playback bar holds play and pause, the speed (2× at first, or 1×), arrows to the previous and
the next act, the act playing and the time played. While it plays, the app takes no clicks or
keys of its own: a click on the page or the space bar pauses and resumes the run. Once it ends,
anything only a server could do says "not available in the demo".

- **The card agents' pages** open beside the review, one at a time: a plain page per card agent
  with a file picker, an upload button and the statements it holds.
- **Where a statement comes from** is a card before each upload: the steps on the card's own
  website, beside a sample statement page built from the agent's charges.
- **The days between statements** are a card, "three days later", before the second agent's
  statement arrives; the progress lines that follow carry that day's times.
