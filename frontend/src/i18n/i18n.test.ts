import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import categories from '../../../config/categories.json'
import * as agentsApi from '../api/agents.ts'
import * as auth from '../api/auth.ts'
import * as reviewsApi from '../api/reviews.ts'
import { ApiException, NetworkError } from '../api/client.ts'
import type { Transaction } from '../api/types.ts'
import { formatTimestamp } from '../format.ts'
import { App } from '../App.tsx'
import { FakeEventSource } from '../test/fakeEventSource.ts'
import en from './en.json'
import he from './he.json'
import { categoryDescription, categoryName, i18n, STORAGE_KEY } from './index.ts'
import errorCodes from '../api/errorCodes.json'
import { errorText, failureText } from './errorText.ts'
import { LanguageSwitcher } from './LanguageSwitcher.tsx'

vi.mock('../api/agents.ts')
vi.mock('../api/auth.ts')
vi.mock('../api/reviews.ts')

function leafKeys(tree: object, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' ? leafKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  )
}

// Re-runs the module's start-up, which reads the stored language, as a page load does.
async function freshStart() {
  document.documentElement.removeAttribute('dir')
  document.documentElement.removeAttribute('lang')
  vi.resetModules()
  await import('./index.ts')
  return import('./LanguageSwitcher.tsx')
}

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('he')
})
afterEach(() => vi.restoreAllMocks())

describe('translations', () => {
  it('same keys in he and en', () => {
    expect(leafKeys(he).sort()).toEqual(leafKeys(en).sort())
  })

  it('first visit is Hebrew rtl', async () => {
    await freshStart()
    expect(document.documentElement.dir).toBe('rtl')
    expect(document.documentElement.lang).toBe('he')
  })

  it('switch to English sets ltr and stores it', async () => {
    render(createElement(LanguageSwitcher))
    await userEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(document.documentElement.dir).toBe('ltr')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('en')
  })

  it('storage unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const fresh = await freshStart()
    expect(document.documentElement.dir).toBe('rtl')
    render(createElement(fresh.LanguageSwitcher))
    await userEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('a stored English choice starts in English ltr', async () => {
    localStorage.setItem(STORAGE_KEY, 'en')
    await freshStart()
    expect(document.documentElement.lang).toBe('en')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('an invalid stored value starts in Hebrew', async () => {
    localStorage.setItem(STORAGE_KEY, 'fr')
    await freshStart()
    expect(document.documentElement.lang).toBe('he')
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('switcher marks the current language', async () => {
    render(createElement(LanguageSwitcher))
    const english = screen.getByRole('button', { name: 'EN' })
    const hebrew = screen.getByRole('button', { name: 'עב' })
    expect(hebrew).toHaveAttribute('aria-pressed', 'true')
    expect(english).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(english)
    expect(english).toHaveAttribute('aria-pressed', 'true')
    expect(hebrew).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(hebrew)
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('category names follow the language', async () => {
    expect(categoryName('groceries')).toBe(categories.groceries.he.name)
    expect(categoryDescription('groceries')).toBe(categories.groceries.he.description)
    await i18n.changeLanguage('en')
    expect(categoryName('groceries')).toBe('Groceries')
  })
})

describe('error texts', () => {
  it('every backend code has a locale entry', () => {
    for (const code of errorCodes) {
      expect(he.errors, code).toHaveProperty([code])
      expect(en.errors, code).toHaveProperty([code])
    }
  })

  it('month-reviewed shows translated text with month', () => {
    expect(errorText('month-reviewed', { month: '2026-09', reviewId: 'r1' })).toBe(
      he.errors['month-reviewed'].replace('{{month}}', '2026-09'),
    )
  })

  it('unknown code shows generic text', () => {
    expect(errorText('brand-new', {})).toBe(he.errors.unknown)
    expect(errorText(undefined, {})).toBe(he.errors.unknown)
  })

  it('words the next start in the page language and the rejected ids without their reasons', async () => {
    const limit = errorText('daily-limit', { limit: 3, nextStart: '2026-10-14T09:00:00+00:00' })
    expect(limit).toBe(
      he.errors['daily-limit']
        .replace('{{limit}}', '3')
        .replace('{{nextStart}}', formatTimestamp('2026-10-14T09:00:00+00:00')),
    )
    const invalid = { missing: ['remote:amex'], unknown: ['x'], invalid: { 'cat:a': 'English reason' } }
    const text = errorText('invalid-answers', invalid)
    expect(text).toContain('remote:amex')
    expect(text).toContain('cat:a')
    expect(text).not.toContain('English reason')
    await i18n.changeLanguage('en')
    try {
      expect(errorText('agent-unusable', { agent: 'amex' })).toBe(
        'Card agent amex could not be used: it is unreachable or does not follow the contract.',
      )
    } finally {
      await i18n.changeLanguage('he')
    }
  })

  it('words a caught error by its code, a failed fetch as a network error, any other as unknown', () => {
    const coded = new ApiException(409, { code: 'review-busy', params: {}, message: 'busy' })
    expect(failureText(coded)).toBe(he.errors['review-busy'])
    const unanswered = new NetworkError('/api/x', new TypeError('Failed to fetch'))
    expect(failureText(unanswered)).toBe(he.errors.network)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(failureText(new Error('boom'))).toBe(he.errors.unknown)
    expect(logged).toHaveBeenCalledOnce()
  })

  it('words a TypeError thrown outside fetch as unknown and logs it', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const bug = new TypeError("Cannot read properties of undefined (reading 'text')")
    expect(failureText(bug)).toBe(he.errors.unknown)
    expect(logged).toHaveBeenCalledExactlyOnceWith('unexpected failure', bug)
  })
})

// Data that is not page text: agent names and the shekel code. Server-provided error and status
// texts are not in this review.
const ALLOWED_WORDS = new Set(['amex', 'ILS', 'USD', 'Google', 'GitHub'])

const row: Transaction = {
  id: 't1', agent: 'amex', transactionDate: '2026-09-02', chargeDate: '2026-10-02',
  merchant: 'שופרסל', rawMerchant: 'SHUFERSAL', merchantKey: 'shufersal', amount: '120.50',
  originalAmount: '10.00', originalCurrency: 'USD', standingOrder: true, abroad: true,
  installment: { number: 2, total: 3 }, category: 'groceries', confidence: 'medium',
}

// Google draws its own button, in its own language, over the page's sign-in button; the language
// switch names each language in its own script.
function englishWords(root: HTMLElement): string[] {
  const page = root.cloneNode(true) as HTMLElement
  page.querySelectorAll('.sign-in-google, .language-switcher').forEach((part) => part.remove())
  const words = (page.textContent ?? '').match(/[A-Za-z]{3,}/g) ?? []
  return words.filter((word) => !ALLOWED_WORDS.has(word))
}

function emit(type: string, data: object, seq: number) {
  const stamped = JSON.stringify({ ...data, at: '2026-10-14T09:00:00+00:00' })
  act(() => FakeEventSource.last().emit(type, stamped, String(seq)))
}

describe('page text', () => {
  beforeEach(() => {
    FakeEventSource.reset()
    vi.stubGlobal('EventSource', FakeEventSource)
    vi.mocked(auth.me).mockResolvedValue({ id: '1001', email: null, name: null })
    vi.mocked(agentsApi.getAgents).mockResolvedValue({ agents: ['amex'] })
    vi.mocked(reviewsApi.getExpected).mockResolvedValue({
      basedOn: '2026-08',
      transactions: [{ ...row, id: 'expected-1', confidence: 'high' }],
      categories: { amex: { 'expected-1': 'groceries' } },
      chosen: {},
      totals: [{ category: 'groceries', spent: '240.50', limit: '100.00', over: true }],
      standingOrders: '240.50',
    })
    vi.mocked(reviewsApi.fetchReport).mockResolvedValue('דוח')
    vi.mocked(reviewsApi.getMonth).mockImplementation((month) =>
      Promise.resolve({
        month, review: { id: 'r1', status: 'completed' }, limit: 3, startsLeft: 2, nextStart: null,
      }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  // It renders the whole app and clicks through a review; on a loaded machine that passes the 5 s
  // default, so it gets three times that.
  it('has no hard-coded English in a completed review in Hebrew', async () => {
    const user = userEvent.setup()
    render(createElement(App))
    await screen.findByRole('heading', { name: he.review.title })
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    emit('agent.discovered', { agent: 'amex' }, 1)
    emit('transactions.batch', { agent: 'amex', month: '2026-09', count: 1, transactions: [row] }, 2)
    emit('review.question', { questions: [] }, 3)
    emit('review.totals', {
      currency: 'ILS',
      totals: [
        { category: 'groceries', spent: '120.50', limit: '100.00', over: true },
        { category: 'dining', spent: '0.00', limit: null, over: false },
      ],
      categories: { amex: { t1: 'groceries' } }, chosen: { amex: ['t1'] },
      options: ['groceries', 'dining'], standingOrders: '120.50', skipped: ['amex'],
    }, 4)
    emit('review.writing', {}, 5)
    emit('review.report', { text: 'דוח' }, 6)
    emit('review.failed', { code: 'agent-unusable', params: { agent: 'amex' }, message: 'x' }, 7)
    emit('review.status', { status: 'waiting' }, 8)
    emit('review.status', { status: 'running' }, 9)
    emit('review.status', { status: 'completed' }, 10)
    // The feed folds once the review completed, and the transactions start folded; both are
    // unfolded so their text is checked too.
    const feed = await screen.findByRole('button', { name: i18n.t('feed.title') })
    if (feed.getAttribute('aria-expanded') === 'false') await user.click(feed)
    await user.click(await screen.findByRole('button', { name: /^עסקאות גולמיות/ }))
    expect(screen.getByRole('table', { name: i18n.t('transactions.table') })).toBeInTheDocument()
    // A reloaded review's report is read again in the page's language.
    expect(await screen.findByText('דוח', { selector: 'pre' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('feed.title') })).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    expect(englishWords(document.body)).toEqual([])
  }, 15_000)

  it('has no hard-coded English in a paused review with a card agent question in Hebrew', async () => {
    vi.mocked(reviewsApi.getMonth).mockImplementation((month) =>
      Promise.resolve({
        month, review: { id: 'r1', status: 'waiting' }, limit: 3, startsLeft: 2, nextStart: null,
      }),
    )
    render(createElement(App))
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    const english = 'No statement covers 2026-09. Load it and continue.'
    emit('agent.status', { agent: 'amex', state: 'TASK_STATE_INPUT_REQUIRED', text: english }, 1)
    emit('review.question', {
      questions: [{
        id: 'remote:amex', kind: 'remote-input', agent: 'amex', text: english,
        reason: 'statement-missing', link: 'http://localhost:8020/statements.html',
        actions: ['continue', 'skip'],
      }],
    }, 2)
    emit('review.status', { status: 'waiting' }, 3)
    await screen.findByRole('button', { name: i18n.t('question.action.skip', { agent: 'amex' }) })
    expect(screen.getAllByText(/amex/).length).toBeGreaterThan(0)
    expect(englishWords(document.body)).toEqual([])
  })

  it('has no hard-coded English in an error alert in Hebrew', async () => {
    vi.mocked(reviewsApi.getMonth).mockImplementation((month) =>
      Promise.resolve({ month, review: null, limit: 3, startsLeft: 2, nextStart: null }),
    )
    const detail = {
      code: 'daily-limit', params: { limit: 3, nextStart: '2026-10-14T09:00:00+00:00' },
      message: 'All 3 reviews were started',
    }
    vi.mocked(reviewsApi.startReview).mockRejectedValue(new ApiException(429, detail))
    const user = userEvent.setup()
    render(createElement(App))
    const start = await screen.findByRole('button', { name: i18n.t('month.start') })
    await vi.waitFor(() => expect(start).toBeEnabled())
    await user.click(start)
    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('errors.daily-limit', {
      limit: 3, nextStart: formatTimestamp(detail.params.nextStart),
    }))
    expect(englishWords(document.body)).toEqual([])
  })

  it('has no hard-coded English on the signed-out landing page in Hebrew', async () => {
    vi.mocked(auth.me).mockRejectedValue(new ApiException(401, 'sign in to continue'))
    vi.mocked(auth.getAuthConfig).mockResolvedValue({ clientId: 'test' })
    const user = userEvent.setup()
    render(createElement(App))
    await user.click(await screen.findByRole('button', { name: i18n.t('landing.more') }))
    expect(englishWords(document.body)).toEqual([])
    await user.click(screen.getByRole('button', { name: i18n.t('signIn.why') }))
    expect(englishWords(document.body)).toEqual([])
  })

  it('offers the switch on the signed-out landing, which flips its text and direction', async () => {
    vi.mocked(auth.me).mockRejectedValue(new ApiException(401, 'sign in to continue'))
    vi.mocked(auth.getAuthConfig).mockResolvedValue({ clientId: 'test' })
    const user = userEvent.setup()
    render(createElement(App))
    expect(await screen.findByText(he.landing.tagline)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByText(en.landing.tagline)).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('titles the tab in the page language', async () => {
    expect(document.title).toBe(he.app.title)
    await i18n.changeLanguage('en')
    expect(document.title).toBe(en.app.title)
  })
})
