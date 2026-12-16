import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getAgents } from '../../api/agents.ts'
import {
  answerReview,
  clearReview,
  getExpected,
  getMonth,
  recategorizeReview,
  rescanReview,
  startReview,
} from '../../api/reviews.ts'
import type {
  Answers,
  ExpectedData,
  MerchantCategories,
  MonthView,
  ReviewStatus,
  SequencedEvent,
  TotalsData,
} from '../../api/types.ts'
import { asError, errorText, failureText } from '../../i18n/errorText.ts'
import { type Language, useLanguage } from '../../i18n/index.ts'
import { useReviewEvents } from '../../hooks/useReviewEvents.ts'
import { EventFeed } from './EventFeed.tsx'
import { MonthPicker, currentMonth } from './MonthPicker.tsx'
import { QuestionCard } from './QuestionCard.tsx'
import { Report } from './Report.tsx'
import { TotalsChart } from './TotalsChart.tsx'
import { TransactionsSection } from './TransactionsSection.tsx'

const MONTH_PARAM = 'month'

/** Which raw transactions are listed; picks counts the choices that unfold the list: a category
 * or the standing orders chosen in the totals, and the expected charges ticked by hand. */
interface Shown {
  category: string | null
  standingOrders: boolean
  picks: number
}

const SHOW_ALL: Shown = { category: null, standingOrders: false, picks: 0 }

/** The expected charges as fetched against one totals event; later totals make them stale. */
interface Fetched {
  totalsSeq: number
  data: ExpectedData
}

/** The status an event sets: review.status names it and review.failed fails the review. */
function statusOf(event: SequencedEvent): ReviewStatus | null {
  if (event.type === 'review.status') return event.data.status
  if (event.type === 'review.failed') return 'failed'
  return null
}

/**
 * The review's status, taken from its log. The server writes each status together with its
 * event, so every replica's API already reports any status read here. Until the log holds a status
 * event, the status read with the month applies. Once answers or categories are accepted while the
 * latest status event is the one numbered sentAt, the review counts as running until a later status
 * event arrives.
 */
function currentStatus(
  events: SequencedEvent[],
  monthStatus: ReviewStatus,
  sentAt: number | null,
): { status: ReviewStatus; seq: number } {
  const logged = events.flatMap((e) => {
    const status = statusOf(e)
    return status === null ? [] : [{ status, seq: e.seq }]
  })
  const latest = logged.at(-1) ?? { status: monthStatus, seq: 0 }
  return sentAt !== null && latest.seq <= sentAt ? { status: 'running', seq: latest.seq } : latest
}

/** The review's totals as they read with the expected rows counted; every reader of the totals,
 * the raw transactions included, then treats expected rows as it treats charged ones. */
function withExpectedRows(actual: TotalsData, expected: ExpectedData): TotalsData {
  const agents = new Set([...Object.keys(actual.categories), ...Object.keys(expected.categories)])
  return {
    ...actual,
    totals: expected.totals,
    standingOrders: expected.standingOrders,
    categories: Object.fromEntries(
      [...agents].map((a) => [a, { ...actual.categories[a], ...expected.categories[a] }]),
    ),
    chosen: Object.fromEntries(
      [...agents].map((a) => [a, [...(actual.chosen[a] ?? []), ...(expected.chosen[a] ?? [])]]),
    ),
  }
}

/** The month lives in the URL so a reload or a shared link reopens the month and its review. */
function putMonthInUrl(month: string) {
  const url = new URL(window.location.href)
  url.searchParams.set(MONTH_PARAM, month)
  window.history.replaceState(window.history.state, '', url)
}

/** A review started in this page and the language it started in. */
interface Started {
  id: string
  language: Language
}

export function ReviewPage() {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const [agents, setAgents] = useState<string[] | null>(null)
  const [month, setMonth] = useState(
    () => new URLSearchParams(window.location.search).get(MONTH_PARAM) ?? currentMonth(new Date()),
  )
  const [fetchedView, setFetchedView] = useState<MonthView | null>(null)
  // Bumped after a start or a clear, so the month is read again.
  const [viewVersion, setViewVersion] = useState(0)
  const [error, setError] = useState<Error | null>(null)
  const [busy, setBusy] = useState(false)
  // A reloaded page holds none, so the report of a review it did not start has no known language.
  const [started, setStarted] = useState<Started | null>(null)
  // The seq of the latest status event at the moment answers or categories were accepted.
  const [sentAt, setSentAt] = useState<number | null>(null)
  const [shown, setShown] = useState<Shown>(SHOW_ALL)
  // The person's own tick or untick; until they make one, a review that skipped a card agent shows
  // the expected charges, since the skipped card's recurring charges are otherwise missing.
  const [expectedChoice, setExpectedChoice] = useState<boolean | null>(null)
  const [fetchedExpected, setFetchedExpected] = useState<Fetched | null>(null)
  // A view of a month no longer picked is stale and shows nothing.
  const view = fetchedView !== null && fetchedView.month === month ? fetchedView : null
  const review = view === null ? null : view.review
  const reviewId = review === null ? null : review.id
  // The review-scoped state starts over whenever another review is shown.
  const [stateOf, setStateOf] = useState<string | null>(null)
  if (stateOf !== reviewId) {
    setStateOf(reviewId)
    setSentAt(null)
    setShown(SHOW_ALL)
    setExpectedChoice(null)
    setFetchedExpected(null)
  }
  const { events, streamError } = useReviewEvents(reviewId)
  const current = review === null ? null : currentStatus(events, review.status, sentAt)
  const status = current === null ? null : current.status
  const question = events.findLast((e) => e.type === 'review.question')
  const pause = status === 'waiting' && question?.type === 'review.question' ? question : null
  const totals = events.findLast((e) => e.type === 'review.totals')
  const report = events.findLast((e) => e.type === 'review.report')
  const failure = events.findLast((e) => e.type === 'review.failed')
  const inProgress = status === 'running' || status === 'waiting'
  // A reload replays the log one event at a time, passing through the running and waiting states
  // of a review that has long ended; the review's status, fetched with the month, tells a live
  // review apart.
  const liveInThisPage =
    inProgress && review !== null && (review.status === 'running' || review.status === 'waiting')
  // A finished review has totals, and a report where the deployment writes one; an intermediate
  // one also has skipped card agents that a rescan fetches again.
  const finished = status === 'completed' || status === 'intermediate'
  const totalsSeq = totals?.type === 'review.totals' ? totals.seq : null
  // A report narrates the totals published before it, so one older than the latest totals
  // describes totals the page no longer shows.
  const currentReport =
    report?.type === 'review.report' && totalsSeq !== null && report.seq > totalsSeq
      ? report
      : null
  const actualTotals = totals?.type === 'review.totals' ? totals.data : null
  const skipped = actualTotals === null ? [] : actualTotals.skipped
  // Expected charges stand in for the recurring charges of a skipped card agent; once every card
  // agent's statement is in, there is nothing for them to stand in for.
  const withExpected = skipped.length > 0 && (expectedChoice ?? true)
  const expected =
    withExpected && finished && fetchedExpected !== null && fetchedExpected.totalsSeq === totalsSeq
      ? fetchedExpected.data
      : null
  const shownTotals =
    actualTotals !== null && expected !== null ? withExpectedRows(actualTotals, expected) : actualTotals
  // The server refuses to clear a running review; one that ended or waits for answers can go.
  const clearable = status !== null && status !== 'running'

  useEffect(() => {
    let current = true
    getAgents().then(
      (response) => current && setAgents(response.agents),
      (e: unknown) => current && setError(asError(e)),
    )
    return () => {
      current = false
    }
  }, [])

  useEffect(() => {
    // A cleared month field names no month to read.
    if (month === '') return
    let current = true
    getMonth(month).then(
      (fetched) => current && setFetchedView(fetched),
      (e: unknown) => current && setError(asError(e)),
    )
    return () => {
      current = false
    }
  }, [month, viewVersion])

  // Fetched on the first tick and kept while the box is toggled; new totals, as after a
  // recategorize, make the kept answer stale and the next shown state fetches again.
  const expectedStale =
    withExpected && finished && totalsSeq !== null && fetchedExpected?.totalsSeq !== totalsSeq
  useEffect(() => {
    if (!expectedStale || reviewId === null || totalsSeq === null) return
    let current = true
    getExpected(reviewId).then(
      (data) => current && setFetchedExpected({ totalsSeq, data }),
      (e: unknown) => current && setError(asError(e)),
    )
    return () => {
      current = false
    }
  }, [expectedStale, reviewId, totalsSeq])

  function pick(picked: string) {
    setError(null)
    setMonth(picked)
    if (picked !== '') putMonthInUrl(picked)
  }

  /** Start or clear, then read the month again: a refusal too may mean the month moved on. */
  async function act(action: () => Promise<unknown>) {
    setError(null)
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(asError(e))
    } finally {
      setBusy(false)
      setViewVersion((v) => v + 1)
    }
  }

  async function submit(statusSeq: number, answers: Answers) {
    if (reviewId === null) return
    setError(null)
    setBusy(true)
    try {
      await answerReview(reviewId, answers)
      setSentAt(statusSeq)
    } catch (e) {
      setError(asError(e))
    } finally {
      setBusy(false)
    }
  }

  /** Rerun the finished review; it counts as running from the moment the server accepts. */
  async function rerun(send: (id: string) => Promise<void>): Promise<boolean> {
    if (reviewId === null || current === null) return false
    const statusSeq = current.seq
    setError(null)
    try {
      await send(reviewId)
      setSentAt(statusSeq)
      return true
    } catch (e) {
      setError(asError(e))
      return false
    }
  }

  function recategorize(categories: MerchantCategories): Promise<boolean> {
    return rerun((id) => recategorizeReview(id, categories))
  }

  async function rescan() {
    setBusy(true)
    await rerun(rescanReview)
    setBusy(false)
  }

  return (
    <main>
      {/* Two panels: running the review (the month, its progress, questions and skipped cards),
          then what it found (the transactions, totals and report). */}
      <div className="panel">
        <h2>{t('review.title')}</h2>
        <MonthPicker
          month={month}
          view={view}
          clearable={clearable}
          busy={busy}
          agents={agents}
          onMonth={pick}
          onStart={() => {
            putMonthInUrl(month)
            void act(async () => {
              const { id } = await startReview(month, language)
              setStarted({ id, language })
            })
          }}
          onClear={() => {
            if (reviewId !== null) void act(() => clearReview(reviewId))
          }}
        />
        {error !== null && <p role="alert" className="error">{failureText(error)}</p>}
        {streamError !== null && <p role="alert" className="error">{t('review.streamError', {
              message: t(`streamErrors.${streamError.code}`, { type: streamError.type }),
            })}</p>}
        {failure?.type === 'review.failed' && (
          <p role="alert" className="failure">
            {t('review.failed', {
              message: errorText(failure.data.code, failure.data.params),
            })}
          </p>
        )}
        {reviewId !== null && (
          <EventFeed events={events} working={status === 'running'} inProgress={inProgress} />
        )}
        {pause !== null && current !== null && (
          <QuestionCard
            key={pause.seq}
            questions={pause.data.questions}
            submitting={busy}
            onSubmit={(answers) => submit(current.seq, answers)}
          />
        )}
        {skipped.length > 0 && (
          <section>
            <p className="notice">{t('review.skipped', { agents: skipped.join(', ') })}</p>
            {status === 'intermediate' && (
              <>
                <button type="button" disabled={busy} onClick={() => void rescan()}>
                  {t('review.rescan')}
                </button>{' '}
                <span className="muted">{t('review.rescanHint')}</span>
              </>
            )}
          </section>
        )}
      </div>
      {reviewId !== null && (
        <div className="panel">
          {finished && totalsSeq !== null && skipped.length > 0 && (
            <section>
              <label>
                <input
                  type="checkbox"
                  checked={withExpected}
                  onChange={(e) => {
                    setExpectedChoice(e.target.checked)
                    // Ticking the box is a choice that unfolds the list, as choosing a category is;
                    // the tick a skipped card sets by itself leaves the list as the person left it.
                    if (e.target.checked) setShown((s) => ({ ...s, picks: s.picks + 1 }))
                  }}
                />{' '}
                {t('review.includeExpected')}
              </label>{' '}
              {expected !== null && (
                <span className="muted">
                  {expected.basedOn === null
                    ? t('review.noExpectedBasis')
                    : t('review.expectedBasis', { month: expected.basedOn })}
                </span>
              )}
            </section>
          )}
          {reviewId !== null && (
            <TransactionsSection
              key={reviewId}
              events={events}
              expected={expected === null ? [] : expected.transactions}
              totals={shownTotals}
              onRecategorize={finished ? recategorize : null}
              category={shown.category}
              standingOrders={shown.standingOrders}
              onStandingOrders={(standingOrders) => setShown((s) => ({ ...s, standingOrders }))}
              inProgress={liveInThisPage}
              picks={shown.picks}
            />
          )}
          {shownTotals !== null && shownTotals.totals.length > 0 && (
            <TotalsChart
              totals={shownTotals.totals}
              standingOrders={shownTotals.standingOrders}
              withExpected={expected !== null}
              selected={shown.category}
              onSelect={(category) =>
                setShown(({ picks }) => ({ category, standingOrders: false, picks: picks + 1 }))
              }
              onSelectStandingOrders={() =>
                setShown(({ picks }) => ({
                  category: null, standingOrders: true, picks: picks + 1,
                }))
              }
            />
          )}
          {/* A rerun's old report is stale and, on a reloaded page, of unknown language. */}
          {reviewId !== null && finished && currentReport !== null && (
            <Report
              reviewId={reviewId}
              streamed={currentReport.data.text}
              startLanguage={started?.id === reviewId ? started.language : null}
              outOfSync={expected !== null}
            />
          )}
        </div>
      )}
    </main>
  )
}
