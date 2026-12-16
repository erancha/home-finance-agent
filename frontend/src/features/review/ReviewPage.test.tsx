import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { t } from 'i18next'
import { shekels } from '../../test/shekels.ts'
import { categoryName, lineOf } from '../../i18n/index.ts'
import { formatDate } from '../../format.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as agentsApi from '../../api/agents.ts'
import * as api from '../../api/reviews.ts'
import type { ExpectedData, MonthView, Transaction } from '../../api/types.ts'
import { FakeEventSource } from '../../test/fakeEventSource.ts'
import { ApiException } from '../../api/client.ts'
import { ReviewPage } from './ReviewPage.tsx'

vi.mock('../../api/reviews.ts')
vi.mock('../../api/agents.ts')

const row: Transaction = {
  id: 't1', agent: 'amex', transactionDate: '2026-09-02', chargeDate: '2026-10-02',
  merchant: 'שופרסל', rawMerchant: 'SHUFERSAL', merchantKey: 'shufersal', amount: '120.50',
  originalAmount: null,
  originalCurrency: null, standingOrder: false, abroad: false, installment: null,
  category: 'uncategorized', confidence: 'medium',
}
const question = {
  id: 'cat:שופרסל',
  kind: 'categorize' as const,
  merchant: 'שופרסל',
  options: ['groceries', 'dining'],
  transactions: [row],
}
const remoteQuestion = {
  id: 'remote:amex', kind: 'remote-input' as const, agent: 'amex', text: 'Enter the SMS code',
  reason: 'auth', link: null, actions: ['continue', 'skip'],
}
const unusable = {
  code: 'agent-unusable', params: { agent: 'amex' }, message: 'amex does not advertise the skill',
}
const totals = {
  currency: 'ILS',
  totals: [{ category: 'dining', spent: '120.50', limit: '100.00', over: true }],
  categories: { amex: { t1: 'dining' } },
  chosen: {},
  options: ['groceries', 'dining'],
  standingOrders: '0.00',
  skipped: [],
}

const gymExpected: Transaction = {
  ...row, id: 'expected-g1', merchant: 'וים קלאבס', merchantKey: 'gym', amount: '250.00',
  standingOrder: true, category: 'health', confidence: 'high',
}
const expected: ExpectedData = {
  basedOn: '2026-08',
  transactions: [gymExpected],
  categories: { amex: { 'expected-g1': 'health' } },
  chosen: { amex: ['expected-g1'] },
  totals: [
    ...totals.totals,
    { category: 'health', spent: '250.00', limit: null, over: false },
  ],
  standingOrders: '250.00',
}

/** Runs a review to completion, with one raw row counted under dining. */
/** A finished review: completed, or intermediate when it skipped card agents. */
async function completedReview(skipped: string[] = []) {
  const user = await startReview()
  emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 1, transactions: [row] }, 1)
  emit('review.totals', { ...totals, skipped }, 2)
  emit('review.report', { text: 'Budget review for 2026-09' }, 3)
  emit('review.status', { status: skipped.length > 0 ? 'intermediate' : 'completed' }, 4)
  return user
}

/** The review the server holds for the month asked about; set by a start or a test. */
let standing: MonthView['review'] = null

function monthView(month: string): MonthView {
  return { month, review: standing, limit: 3, startsLeft: standing === null ? 3 : 2, nextStart: null }
}

/** Sends an event as the server would, stamped with the time it was logged. */
function emit(type: string, data: object, seq: number) {
  const stamped = JSON.stringify({ ...data, at: '2026-10-14T09:00:00+00:00' })
  act(() => FakeEventSource.last().emit(type, stamped, String(seq)))
}

async function startReview() {
  const user = userEvent.setup()
  render(<ReviewPage />)
  const start = screen.getByRole('button', { name: t('month.start') })
  await waitFor(() => expect(start).toBeEnabled())
  await user.click(start)
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
  return user
}

beforeEach(() => {
  FakeEventSource.reset()
  vi.stubGlobal('EventSource', FakeEventSource)
  standing = null
  vi.mocked(api.getMonth).mockImplementation((month) => Promise.resolve(monthView(month)))
  vi.mocked(api.startReview).mockImplementation(() => {
    standing = { id: 'r1', status: 'running' }
    return Promise.resolve({ id: 'r1' })
  })
  vi.mocked(api.answerReview).mockResolvedValue(undefined)
  vi.mocked(api.fetchReport).mockResolvedValue('Budget review for 2026-09')
  vi.mocked(agentsApi.getAgents).mockResolvedValue({ agents: ['amex'] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('ReviewPage', () => {
  it('explains that no card agent is connected and offers no start', async () => {
    vi.mocked(agentsApi.getAgents).mockResolvedValue({ agents: [] })
    render(<ReviewPage />)
    expect(await screen.findByRole('status')).toHaveTextContent(t('month.noAgents'))
    expect(screen.queryByRole('button', { name: t('month.start') })).toBeNull()
  })

  // Its simulated clicks and selections each re-render the whole page; on a loaded machine they
  // pass the 5 s default, so this test gets three times that.
  it('runs a review from start to report on its events alone', async () => {
    const user = await startReview()
    expect(api.startReview).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}$/), 'he')

    emit('transactions.batch', {
      agent: 'amex', month: '2026-09', count: 1, transactions: [row],
    }, 1)
    emit('review.question', { questions: [question] }, 2)
    expect(screen.queryByRole('combobox')).toBeNull()
    emit('review.status', { status: 'waiting' }, 3)
    expect(screen.getByText(t('feed.transactionsBatch', { n: 1, agent: 'amex' }))).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: t('transactions.table') })).toBeNull()
    await user.click(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
    const raw = screen.getByRole('table', { name: t('transactions.table') })
    expect(within(raw).getByText('שופרסל').tagName).toBe('BDI')

    await user.selectOptions(screen.getByRole('combobox', { name: t('question.categoryFor', { merchant: 'שופרסל' }) }), 'dining')
    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(api.answerReview).toHaveBeenCalledExactlyOnceWith('r1', { 'cat:שופרסל': 'dining' })
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())

    const progress = () => screen.getByRole('button', { name: t('feed.title') })
    expect(progress()).toHaveAttribute('aria-expanded', 'true')
    emit('review.status', { status: 'running' }, 4)
    emit('review.totals', totals, 5)
    emit('review.report', { text: 'Budget review for 2026-09' }, 6)
    expect(screen.getByText(shekels('120.5'), { selector: 'strong' })).toBeInTheDocument()
    expect(screen.queryByText('Budget review for 2026-09')).toBeNull()
    expect(progress()).toHaveAttribute('aria-expanded', 'true')
    emit('review.status', { status: 'completed' }, 7)
    expect(screen.getByText('Budget review for 2026-09')).toBeInTheDocument()
    expect(progress()).toHaveAttribute('aria-expanded', 'false')
  }, 15_000)

  it('names a review saved before languages in place of its report on a reload', async () => {
    standing = { id: 'r1', status: 'completed' }
    vi.mocked(api.fetchReport).mockRejectedValue(
      new ApiException(409, {
        code: 'review-outdated',
        params: {},
        message: 'the review has no language; clear it and start it again',
      }),
    )
    render(<ReviewPage />)
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    emit('review.totals', totals, 1)
    emit('review.report', { text: 'Budget review for 2026-09' }, 2)
    emit('review.status', { status: 'completed' }, 3)

    expect(await screen.findByRole('alert')).toHaveTextContent(t('errors.review-outdated'))
    expect(screen.queryByText('Budget review for 2026-09')).toBeNull()
  })

  it('hides the old report while a reloaded rescan waits, instead of awaiting its translation', async () => {
    standing = { id: 'r1', status: 'waiting' }
    vi.mocked(api.getExpected).mockResolvedValue(expected)
    render(<ReviewPage />)
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    emit('review.totals', { ...totals, skipped: ['amex'] }, 1)
    emit('review.report', { text: 'Budget review for 2026-09' }, 2)
    emit('review.status', { status: 'intermediate' }, 3)
    emit('review.status', { status: 'running' }, 4)
    emit('review.status', { status: 'waiting' }, 5)

    expect(screen.queryByRole('heading', { name: t('report.title') })).toBeNull()
    expect(screen.queryByText(t('report.translating'))).toBeNull()
  })

  it('keeps the raw transactions folded when a reload replays a review that already completed', async () => {
    standing = { id: 'r1', status: 'completed' }
    render(<ReviewPage />)
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    const low = { ...row, confidence: 'low' as const }
    emit('review.status', { status: 'running' }, 1)
    emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 1, transactions: [low] }, 2)
    emit('review.question', { questions: [question] }, 3)
    emit('review.status', { status: 'waiting' }, 4)
    emit('review.status', { status: 'running' }, 5)
    emit('review.totals', totals, 6)
    emit('review.report', { text: 'Budget review for 2026-09' }, 7)
    emit('review.status', { status: 'completed' }, 8)

    expect(await screen.findByRole('button', { name: t('transactions.title', { total: 1 }) }))
      .toHaveAttribute('aria-expanded', 'false')
  })

  it('lists the raw transactions of the category chosen in the totals, and all from Totals', async () => {
    const user = await startReview()
    emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 1, transactions: [row] }, 1)
    emit('review.totals', totals, 2)

    await user.click(screen.getByRole('button', { name: categoryName(lineOf('dining')) }))
    const filtered = screen.getByRole('button', {
      name: t('transactions.titleFiltered', {
        filters: categoryName(lineOf('dining')), shown: 1, total: 1,
      }),
    })
    expect(filtered).toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('button', { name: t('totals.title') }))
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
      .toHaveAttribute('aria-expanded', 'true')
  })

  it('lists the standing orders chosen in the totals until the box is cleared', async () => {
    const user = await startReview()
    const gym = { ...row, id: 't2', merchant: 'וים קלאבס', standingOrder: true }
    const rows = [row, gym]
    emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 2, transactions: rows }, 1)
    emit('review.totals', { ...totals, standingOrders: '120.50' }, 2)

    await user.click(screen.getByRole('button', { name: t('totals.standingOrders') }))
    expect(screen.getByRole('button', { name: t('transactions.titleFiltered', { filters: t('transactions.standingOrders'), shown: 1, total: 2 }) }))
      .toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('checkbox', { name: t('transactions.standingOrdersOnly') }))
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 2 }) })).toBeInTheDocument()
  })

  it('recategorizes a merchant from the raw transactions once the review completed', async () => {
    const user = await startReview()
    emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 1, transactions: [row] }, 1)
    await user.click(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()

    emit('review.totals', totals, 2)
    emit('review.report', { text: 'Budget review for 2026-09' }, 3)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    emit('review.status', { status: 'completed' }, 4)
    const category = screen.getByRole('combobox', { name: t('transactions.categoryFor', { merchant: 'שופרסל', date: formatDate('2026-09-02') }) })
    expect(category).toHaveValue('dining')
    await user.selectOptions(category, 'groceries')
    await user.click(screen.getByRole('button', { name: t('transactions.applyOne') }))

    expect(api.recategorizeReview).toHaveBeenCalledExactlyOnceWith('r1', { shufersal: 'groceries' })
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
    emit('review.status', { status: 'running' }, 5)
    emit('review.totals', { ...totals, categories: { amex: { t1: 'groceries' } } }, 6)
    emit('review.report', { text: 'Rewritten' }, 7)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    emit('review.status', { status: 'completed' }, 8)
    expect(screen.getByRole('combobox', { name: /קטגוריה עבור/ })).toHaveValue('groceries')
    expect(screen.getByText('Rewritten')).toBeInTheDocument()
  })

  it('hides a report older than the totals, as after a rerun that wrote none', async () => {
    await completedReview()
    expect(screen.getByText('Budget review for 2026-09')).toBeInTheDocument()

    emit('review.status', { status: 'running' }, 5)
    emit('review.totals', { ...totals, categories: { amex: { t1: 'groceries' } } }, 6)
    emit('review.status', { status: 'completed' }, 7)

    expect(screen.queryByText('Budget review for 2026-09')).not.toBeInTheDocument()
  })

  it('puts the month of the started review in the URL', async () => {
    await startReview()
    expect(new URLSearchParams(window.location.search).get('month')).toBe(
      vi.mocked(api.startReview).mock.calls[0][0],
    )
  })

  it("opens the review of the month in the URL and offers Clear, not Start", async () => {
    window.history.replaceState(null, '', '/?month=2026-09')
    standing = { id: 'r1', status: 'waiting' }
    render(<ReviewPage />)

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    expect(api.getMonth).toHaveBeenCalledExactlyOnceWith('2026-09')
    expect(FakeEventSource.last().url).toBe('/api/reviews/r1/events')
    emit('review.question', { questions: [question] }, 1)

    expect(screen.getByRole('combobox', { name: t('question.categoryFor', { merchant: 'שופרסל' }) })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('month.start') })).toBeNull()
    expect(screen.getByRole('button', { name: t('month.clear') })).toBeEnabled()
  })

  it('hides the review once another month without one is picked', async () => {
    const user = await startReview()
    standing = null
    const input = screen.getByLabelText(t('month.billingMonth'))
    await user.clear(input)
    await user.type(input, '2020-01')

    await waitFor(() => expect(screen.getByRole('button', { name: t('month.start') })).toBeEnabled())
    expect(screen.queryByRole('button', { name: t('month.clear') })).toBeNull()
    expect(new URLSearchParams(window.location.search).get('month')).toBe('2020-01')
  })

  it('shows why the month cannot be read', async () => {
    vi.mocked(api.getMonth).mockRejectedValue(new ApiException(500, 'Internal Server Error'))
    render(<ReviewPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent(t('errors.unknown'))
    expect(screen.getByRole('button', { name: t('month.start') })).toBeDisabled()
  })

  it('shows a question posed again before the answer was acknowledged', async () => {
    let acknowledge: () => void = () => undefined
    vi.mocked(api.answerReview).mockReturnValue(
      new Promise((resolve) => {
        acknowledge = () => resolve(undefined)
      }),
    )
    const user = await startReview()
    emit('review.question', { questions: [remoteQuestion] }, 1)
    emit('review.status', { status: 'waiting' }, 2)
    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(screen.getByRole('button', { name: t('question.continue') })).toBeDisabled()

    emit('review.status', { status: 'running' }, 3)
    emit('review.question', { questions: [remoteQuestion] }, 4)
    emit('review.status', { status: 'waiting' }, 5)
    await act(async () => acknowledge())

    expect(screen.getByRole('button', { name: t('question.continue') })).toBeEnabled()
  })

  it('shows a failure once, prominently', async () => {
    await startReview()
    emit('review.failed', unusable, 1)
    expect(screen.getByRole('alert')).toHaveTextContent(
      t('review.failed', { message: t('errors.agent-unusable', { agent: 'amex' }) }),
    )
    expect(screen.getAllByText(/amex/)).toHaveLength(2)
    expect(screen.queryByText(/does not advertise/)).toBeNull()
  })

  it('shows a malformed frame as a stream error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await startReview()
    act(() => FakeEventSource.last().emit('review.report', '{oops', '1'))
    expect(screen.getByRole('alert')).toHaveTextContent(
      t('review.streamError', {
        message: t('streamErrors.malformed-frame', { type: 'review.report' }),
      }),
    )
    error.mockRestore()
  })

  it('shows a refused start', async () => {
    const detail = { code: 'month-reviewed', params: { month: '2026-09', reviewId: 'r9' }, message: 'x' }
    vi.mocked(api.startReview).mockRejectedValue(new ApiException(409, detail))
    const user = userEvent.setup()
    render(<ReviewPage />)
    const start = screen.getByRole('button', { name: t('month.start') })
    await waitFor(() => expect(start).toBeEnabled())
    await user.click(start)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      t('errors.month-reviewed', { month: '2026-09' }),
    )
  })

  it('clears a review once it ended, offering Start again', async () => {
    vi.mocked(api.clearReview).mockImplementation(() => {
      standing = null
      return Promise.resolve()
    })
    const user = await startReview()
    expect(screen.getByRole('button', { name: t('month.clear') })).toBeDisabled()

    emit('review.failed', unusable, 1)
    await user.click(screen.getByRole('button', { name: t('month.clear') }))

    expect(api.clearReview).toHaveBeenCalledExactlyOnceWith('r1')
    await waitFor(() => expect(screen.getByRole('button', { name: t('month.start') })).toBeEnabled())
    expect(screen.queryByText(t('errors.agent-unusable', { agent: 'amex' }))).toBeNull()
  })

  it('shows the error text when answers are refused', async () => {
    vi.mocked(api.answerReview).mockRejectedValue(new ApiException(409, { code: 'review-not-waiting', params: {}, message: 'x' }))
    const user = await startReview()
    emit('review.question', { questions: [question] }, 1)
    emit('review.status', { status: 'waiting' }, 2)
    await user.selectOptions(screen.getByRole('combobox'), 'dining')
    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('errors.review-not-waiting'))
  })

  it('adds the charges still expected to the rows and totals, and dims the report', async () => {
    vi.mocked(api.getExpected).mockResolvedValue(expected)
    const user = await completedReview(['visa'])
    const box = screen.getByRole('checkbox', { name: t('review.includeExpected') })
    const report = () => screen.getByText('Budget review for 2026-09').closest('section')

    // Ticked at first; the person's own tick is the one that unfolds the list.
    await user.click(box)
    await user.click(box)

    expect(api.getExpected).toHaveBeenCalledExactlyOnceWith('r1')
    expect(await screen.findByText(t('review.expectedBasis', { month: '2026-08' })))
      .toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 2 }) }))
      .toHaveAttribute('aria-expanded', 'true')
    const raw = screen.getByRole('table', { name: t('transactions.table') })
    const [first] = within(raw).getAllByRole('row').slice(1)
    expect(first).toHaveClass('expected')
    expect(within(first).getByText('וים קלאבס')).toBeInTheDocument()
    expect(within(first).getByText(t('transactions.overruled', { confidence: t('confidence.high') }))).toBeInTheDocument()
    expect(within(raw).getByText(`${t('transactions.expected')}, ${t('details.standingOrder')}`)).toBeInTheDocument()
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.getByRole('button', { name: categoryName('health') })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('totals.standingOrders') }).closest('p'))
      .toHaveTextContent(
        `${t('totals.standingOrders')}: ${shekels('250')} ${t('totals.acrossCategories')}`,
      )
    expect(report()).toHaveClass('out-of-sync')

    await user.click(box)
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: categoryName('health') })).toBeNull()
    expect(report()).not.toHaveClass('out-of-sync')

    await user.click(box)
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 2 }) })).toBeInTheDocument()
    expect(api.getExpected).toHaveBeenCalledOnce()
  })

  it('asks again for the expected charges once the totals changed', async () => {
    vi.mocked(api.getExpected).mockResolvedValue(expected)
    await completedReview(['visa'])
    await waitFor(() => expect(api.getExpected).toHaveBeenCalledOnce())

    emit('review.status', { status: 'running' }, 5)
    emit(
      'review.totals',
      { ...totals, skipped: ['visa'], categories: { amex: { t1: 'groceries' } } },
      6,
    )
    emit('review.status', { status: 'intermediate' }, 7)

    await waitFor(() => expect(api.getExpected).toHaveBeenCalledTimes(2))
  })

  it('says when no earlier month has a completed review to project from', async () => {
    vi.mocked(api.getExpected).mockResolvedValue({
      basedOn: null, transactions: [], categories: {}, chosen: {}, totals: totals.totals,
      standingOrders: '0.00',
    })
    await completedReview(['visa'])
    expect(await screen.findByText(t('review.noExpectedBasis')))
      .toBeInTheDocument()
  })

  it('shows the expected charges once a review that skipped a card agent finished', async () => {
    vi.mocked(api.getExpected).mockResolvedValue(expected)
    const user = await startReview()
    emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 1, transactions: [row] }, 1)
    emit('review.totals', { ...totals, skipped: ['visa'] }, 2)
    emit('review.report', { text: 'Budget review for 2026-09' }, 3)
    // The server refuses the expected charges until the review has finished.
    expect(api.getExpected).not.toHaveBeenCalled()
    emit('review.status', { status: 'intermediate' }, 4)

    const box = screen.getByRole('checkbox', { name: t('review.includeExpected') })
    expect(box).toBeChecked()
    expect(await screen.findByRole('button', { name: t('transactions.title', { total: 2 }) }))
      .toHaveAttribute('aria-expanded', 'false')

    await user.click(box)
    expect(box).not.toBeChecked()
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) })).toBeInTheDocument()
  })

  it('rescans an intermediate review and hides the rescan once it completed', async () => {
    vi.mocked(api.getExpected).mockResolvedValue(expected)
    vi.mocked(api.rescanReview).mockResolvedValue(undefined)
    const user = await startReview()
    emit('review.totals', { ...totals, skipped: ['amex'] }, 1)
    emit('review.report', { text: 'Budget review for 2026-09' }, 2)
    expect(screen.queryByRole('button', { name: t('review.rescan') })).not.toBeInTheDocument()
    emit('review.status', { status: 'intermediate' }, 3)
    const notice = screen.getByText(t('review.skipped', { agents: 'amex' }))
    const rescanButton = screen.getByRole('button', { name: t('review.rescan') })
    // The notice explains the button below it.
    expect(notice.compareDocumentPosition(rescanButton) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy()

    await user.click(rescanButton)
    expect(api.rescanReview).toHaveBeenCalledWith('r1')
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: t('review.rescan') })).not.toBeInTheDocument(),
    )

    emit('review.status', { status: 'running' }, 4)
    expect(screen.queryByText('Budget review for 2026-09')).toBeNull()
    emit('review.totals', totals, 5)
    emit('review.report', { text: 'Budget review for 2026-09, every card' }, 6)
    emit('review.status', { status: 'completed' }, 7)
    expect(screen.getByText('Budget review for 2026-09, every card')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('review.rescan') })).not.toBeInTheDocument()
    expect(screen.queryByText(t('review.skipped', { agents: 'amex' }))).toBeNull()
    // Every card agent's statement is in, so no expected charge stands in for one.
    expect(screen.queryByRole('checkbox', { name: t('review.includeExpected') })).toBeNull()
  })
})
