import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { t } from 'i18next'
import { formatDate, formatShekels } from '../../format.ts'
import { categoryName, i18n } from '../../i18n/index.ts'
import * as auth from '../../api/auth.ts'
import type { Question, Transaction } from '../../api/types.ts'
import { FakeGoogleIdentity } from '../../test/fakeGoogle.ts'
import { QuestionCard } from './QuestionCard.tsx'

vi.mock('../../api/auth.ts')

beforeEach(() => {
  vi.mocked(auth.getAuthConfig).mockResolvedValue({ clientId: 'hfm-test-client' })
  vi.mocked(auth.signIn).mockResolvedValue({ id: '1001', email: 'dana@example.com', name: 'Dana' })
})

const row: Transaction = {
  id: 't1', agent: 'amex', transactionDate: '2026-09-02', chargeDate: '2026-10-02',
  merchant: 'שופרסל', rawMerchant: 'SHUFERSAL', merchantKey: 'shufersal', amount: '120.50',
  originalAmount: null,
  originalCurrency: null, standingOrder: false, abroad: false, installment: null,
  category: 'uncategorized', confidence: 'low',
}
const foreign: Transaction = {
  ...row, id: 't2', transactionDate: '2026-09-17', rawMerchant: 'SHUFERSAL ONLINE',
  amount: '37.20', originalAmount: '9.99', originalCurrency: 'USD', abroad: true,
  installment: { number: 2, total: 3 },
}
const categorize: Question = {
  id: 'cat:שופרסל', kind: 'categorize', merchant: 'שופרסל', transactions: [row, foreign],
  options: ['groceries', 'dining'],
}
const otherMerchant: Question = {
  ...categorize, id: 'cat:gett', merchant: 'Gett', transactions: [{ ...row, id: 't3' }],
}
const remote: Question = {
  id: 'remote:amex', kind: 'remote-input', agent: 'amex', text: 'Enter the SMS code',
  reason: 'auth', link: null, actions: ['continue', 'skip'],
}

describe('QuestionCard', () => {
  it("lists each of a merchant's rows with its date, statement text and details", () => {
    render(<QuestionCard questions={[categorize]} submitting={false} onSubmit={vi.fn()} />)
    const table = screen.getByRole('table', { name: t('question.chargesAt', { merchant: 'שופרסל' }) })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      [formatDate('2026-09-02'), 'amex', 'SHUFERSAL', formatShekels('120.5'), ''],
      [
        formatDate('2026-09-17'), 'amex', 'SHUFERSAL ONLINE', formatShekels('37'),
        `10 USD, ${t('details.installment', { number: 2, total: 3 })}, ${t('details.abroad')}`,
      ],
    ])
  })

  it('continues with the merchants answered and "continue" to every card agent asking', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <QuestionCard
        questions={[categorize, otherMerchant, remote]}
        submitting={false}
        onSubmit={onSubmit}
      />,
    )
    await user.selectOptions(screen.getByLabelText(t('question.categoryFor', { merchant: 'שופרסל' })), 'dining')
    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      'cat:שופרסל': 'dining',
      'remote:amex': 'continue',
    })
  })

  it('skips a card agent at once, keeping the categories chosen so far', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<QuestionCard questions={[categorize, remote]} submitting={false} onSubmit={onSubmit} />)
    await user.selectOptions(screen.getByLabelText(t('question.categoryFor', { merchant: 'שופרסל' })), 'dining')
    await user.click(screen.getByRole('button', { name: t('question.action.skip', { agent: 'amex' }) }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      'cat:שופרסל': 'dining',
      'remote:amex': 'skip',
    })
  })

  it('drops an answer set back to "not sure"', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<QuestionCard questions={[categorize]} submitting={false} onSubmit={onSubmit} />)
    const select = screen.getByLabelText(t('question.categoryFor', { merchant: 'שופרסל' }))

    await user.selectOptions(select, 'dining')
    await user.selectOptions(select, t('question.notSureUncategorized'))
    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({})
  })

  it("offers to keep the card agent's guess when not sure", () => {
    const guessed: Question = {
      ...categorize, transactions: [{ ...row, category: 'groceries' }],
    }
    render(<QuestionCard questions={[guessed]} submitting={false} onSubmit={vi.fn()} />)
    expect(screen.getByRole('option', { name: t('question.notSureKeep', { category: categoryName('groceries') }) })).toBeInTheDocument()
  })

  it('offers a statement request its page, as a button in a new tab, continue and skip', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const linked: Question = {
      ...remote, text: 'No statement covers 2026-10.', reason: 'statement-missing',
      link: 'http://localhost:8020/statements.html', actions: ['continue', 'skip'],
    }
    render(<QuestionCard questions={[linked]} submitting={false} onSubmit={onSubmit} />)

    expect(screen.queryByText('No statement covers 2026-10.')).not.toBeInTheDocument()
    const link = screen.getByRole('link', { name: t('question.openStatements', { agent: 'amex' }) })
    expect(link).toHaveAttribute('href', 'http://localhost:8020/statements.html')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveClass('button', 'prerequisite')
    expect(screen.getByRole('button', { name: t('question.action.skip', { agent: 'amex' }) })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ 'remote:amex': 'continue' })
  })

  it('offers to sign in again, then only continue, when the agent could not verify the person', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const signIn: Question = {
      ...remote, reason: 'sign-in-required', actions: ['continue'],
      text: 'amex-agent could not verify who you are (expired). Sign in again and continue.',
    }
    render(<QuestionCard questions={[signIn]} submitting={false} onSubmit={onSubmit} />)

    expect(screen.queryByText(signIn.text)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('question.action.skip', { agent: 'amex' }) })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    expect(auth.signIn).toHaveBeenCalledExactlyOnceWith(FakeGoogleIdentity.credential)
    expect(await screen.findByText(t('question.signedInAgain', { name: 'dana@example.com' }))).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: t('question.continue') }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ 'remote:amex': 'continue' })
  })

  it('words a statement-missing reason with the page text, not the agent text', () => {
    const missing: Question = { ...remote, reason: 'statement-missing', text: 'No statement here.' }
    render(<QuestionCard questions={[missing]} submitting={false} onSubmit={vi.fn()} />)
    expect(screen.getByText(t('question.reason.statement-missing'))).toBeInTheDocument()
    expect(screen.queryByText('No statement here.')).not.toBeInTheDocument()
  })

  it('shows the agent text for a reason the page does not know', () => {
    render(<QuestionCard questions={[remote]} submitting={false} onSubmit={vi.fn()} />)
    expect(screen.getByText('Enter the SMS code')).toBeInTheDocument()
  })

  it('words the actions in English when the page is English', async () => {
    await i18n.changeLanguage('en')
    render(<QuestionCard questions={[remote]} submitting={false} onSubmit={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'skip amex' })).toBeInTheDocument()
    await i18n.changeLanguage('he')
  })

  it('disables continue and skip while an answer is in flight', () => {
    render(<QuestionCard questions={[categorize, remote]} submitting onSubmit={vi.fn()} />)
    expect(screen.getByRole('button', { name: t('question.continue') })).toBeDisabled()
    expect(screen.getByRole('button', { name: t('question.action.skip', { agent: 'amex' }) })).toBeDisabled()
  })
})
