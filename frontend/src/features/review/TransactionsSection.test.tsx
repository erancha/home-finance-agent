import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { t } from 'i18next'
import { formatDate, formatShekels } from '../../format.ts'
import { shekels } from '../../test/shekels.ts'
import { categoryName } from '../../i18n/index.ts'
import type { ReviewEvent, TotalsData, Transaction } from '../../api/types.ts'
import { TransactionsSection } from './TransactionsSection.tsx'

const row: Transaction = {
  id: 't1', agent: 'amex', transactionDate: '2026-09-02', chargeDate: '2026-10-02',
  merchant: 'שופרסל', rawMerchant: 'SHUFERSAL 12', merchantKey: 'shufersal', amount: '1120.50',
  originalAmount: null, originalCurrency: null, standingOrder: false, abroad: false,
  installment: null, category: 'uncategorized', confidence: 'medium',
}
const sameMerchant: Transaction = { ...row, id: 't2', rawMerchant: 'SHUFERSAL 7' }
const batch = (...transactions: Transaction[]): ReviewEvent => ({
  type: 'transactions.batch',
  data: {
    agent: 'amex', month: '2026-09', count: transactions.length, transactions,
    at: '2026-10-14T09:00:00+00:00',
  },
})
const totals: TotalsData = {
  currency: 'ILS', totals: [], skipped: [],
  categories: { amex: { t1: 'dining', t2: 'dining' } },
  chosen: {},
  options: ['groceries', 'dining'],
  standingOrders: '0.00',
}

describe('TransactionsSection', () => {
  it('starts folded, counting each row once even when a batch repeats it', () => {
    render(
      <TransactionsSection
        events={[batch(row), batch(row, sameMerchant)]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    const toggle = screen.getByRole('button', { name: t('transactions.title', { total: 2 }) })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).toBeNull()

    fireEvent.click(toggle)

    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3)
    expect(screen.getAllByText(categoryName('uncategorized'))).toHaveLength(2)
    expect(screen.getAllByText(shekels('1121'))).toHaveLength(2)
  })

  it('lists the rows of every card agent together by purchase date', () => {
    const late: Transaction = { ...row, id: 'a1', transactionDate: '2026-09-20', merchant: 'late' }
    const early: Transaction = { ...row, id: 'a2', transactionDate: '2026-09-02', merchant: 'early' }
    const middle: Transaction = {
      ...row, id: 'c1', agent: 'cal', transactionDate: '2026-09-10', merchant: 'middle',
    }
    render(
      <TransactionsSection
        events={[batch(late, early), batch(middle)]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress={false}
        picks={1}
      />,
    )
    const merchants = within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1)
      .map((tr) => tr.querySelector('.merchant')?.textContent)
    expect(merchants).toEqual(['early', 'middle', 'late'])
  })

  it("shows each row's details and confidence, with the statement text as a tooltip", () => {
    const installment: Transaction = {
      ...row, installment: { number: 3, total: 10 }, confidence: 'low',
    }
    render(
      <TransactionsSection
        events={[batch(installment)]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell')
    expect(cells.map((c) => c.textContent)).toEqual([
      formatDate('2026-09-02'), 'amex', 'שופרסל', formatShekels('1121'),
      t('details.installment', { number: 3, total: 10 }), categoryName('uncategorized'),
      t('confidence.low'),
    ])
    expect(cells[2]).toHaveAttribute('title', 'SHUFERSAL 12')
    expect(cells[4]).not.toHaveClass('last-installment')
    expect(cells[6]).toHaveClass('confidence-low')
  })

  it.each([
    [6, 'last-installment'],
    [5, 'next-to-last-installment'],
  ])("marks the details of payment %i of an installment plan of 6", (number, style) => {
    const ending: Transaction = { ...row, installment: { number, total: 6 }, confidence: 'low' }
    render(
      <TransactionsSection
        events={[batch(ending)]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell')
    expect(cells[4]).toHaveTextContent(t('details.installment', { number, total: 6 }))
    expect(cells[4]).toHaveClass(style)
  })

  it('shows the category the totals counted, read-only while the review is not completed', () => {
    render(<TransactionsSection
        events={[batch(row)]}
        expected={[]}
        totals={totals}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />)
    fireEvent.click(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
    expect(screen.getByText(categoryName('dining'))).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('applies a category to every row of the merchant and sends it once', async () => {
    const user = userEvent.setup()
    const onRecategorize = vi.fn().mockResolvedValue(true)
    render(
      <TransactionsSection
        events={[batch(row, sameMerchant)]}
        expected={[]}
        totals={totals}
        onRecategorize={onRecategorize}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    await user.click(screen.getByRole('button', { name: t('transactions.title', { total: 2 }) }))
    const apply = screen.getByRole('button', { name: t('transactions.apply') })
    expect(apply).toBeDisabled()

    const [first, second] = screen.getAllByRole('combobox')
    await user.selectOptions(first, 'groceries')
    expect(second).toHaveValue('groceries')
    await user.click(screen.getByRole('button', { name: t('transactions.applyOne') }))

    expect(onRecategorize).toHaveBeenCalledExactlyOnceWith({ shufersal: 'groceries' })
    expect(screen.getByRole('button', { name: t('transactions.apply') })).toBeDisabled()
  })

  it('moves focus to the apply button and sweeps its edge on every category change', async () => {
    const user = userEvent.setup()
    render(
      <TransactionsSection
        events={[batch(row, { ...row, id: 't2', merchantKey: 'gett', merchant: 'Gett' })]}
        expected={[]}
        totals={totals}
        onRecategorize={vi.fn().mockResolvedValue(true)}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    await user.click(screen.getByRole('button', { name: t('transactions.title', { total: 2 }) }))
    const idle = screen.getByRole('button', { name: t('transactions.apply') })
    expect(idle).not.toHaveClass('border-sweep')
    expect(idle).not.toHaveFocus()

    const [first, second] = screen.getAllByRole('combobox')
    await user.selectOptions(first, 'groceries')
    const once = screen.getByRole('button', { name: t('transactions.applyOne') })
    expect(once).toHaveClass('border-sweep')
    expect(once).toHaveFocus()

    await user.selectOptions(second, 'groceries')
    const twice = screen.getByRole('button', { name: t('transactions.applyMany', { n: 2 }) })
    expect(twice).not.toBe(once)
    expect(twice).toHaveClass('border-sweep')
    expect(twice).toHaveFocus()
  })

  it('keeps the choices when the server refuses them', async () => {
    const user = userEvent.setup()
    const onRecategorize = vi.fn().mockResolvedValue(false)
    render(
      <TransactionsSection
        events={[batch(row)]}
        expected={[]}
        totals={totals}
        onRecategorize={onRecategorize}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    await user.click(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
    await user.selectOptions(screen.getByRole('combobox'), 'groceries')
    await user.click(screen.getByRole('button', { name: t('transactions.applyOne') }))

    expect(screen.getByRole('combobox')).toHaveValue('groceries')
    expect(screen.getByRole('button', { name: t('transactions.applyOne') })).toBeEnabled()
  })

  it('opens on a chosen category and lists only the rows the totals counted under it', () => {
    const other: Transaction = { ...row, id: 't3', merchantKey: 'gett', merchant: 'Gett' }
    const counted: TotalsData = {
      ...totals, categories: { amex: { t1: 'dining', t2: 'dining', t3: 'transport' } },
    }
    render(
      <TransactionsSection
        events={[batch(row, sameMerchant, other)]}
        expected={[]}
        totals={counted}
        onRecategorize={null}
        category="transport"
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={1}
      />,
    )
    const toggle = screen.getByRole('button', { name: t('transactions.titleFiltered', { filters: categoryName('transport'), shown: 1, total: 3 }) })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2)
    expect(screen.getByText('Gett')).toBeInTheDocument()
  })

  it('lists the rows of every category a chosen group counts, each with its own category', () => {
    const water: Transaction = { ...row, id: 't3', merchantKey: 'mei', merchant: 'מי אביבים' }
    const counted: TotalsData = {
      ...totals, categories: { amex: { t1: 'housing', t2: 'dining', t3: 'utilities' } },
    }
    render(
      <TransactionsSection
        events={[batch(row, sameMerchant, water)]}
        expected={[]}
        totals={counted}
        onRecategorize={null}
        category="home"
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={1}
      />,
    )
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(within(table).getByText(categoryName('housing'))).toBeInTheDocument()
    expect(within(table).getByText(categoryName('utilities'))).toBeInTheDocument()
  })

  it('lists only the standing orders when asked, and reports the box being toggled', () => {
    const gym: Transaction = { ...row, id: 't3', merchant: 'וים קלאבס', standingOrder: true }
    const onStandingOrders = vi.fn()
    render(
      <TransactionsSection
        events={[batch(row, gym)]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders
        onStandingOrders={onStandingOrders}
        inProgress
        picks={1}
      />,
    )
    expect(screen.getByRole('button', { name: t('transactions.titleFiltered', { filters: t('transactions.standingOrders'), shown: 1, total: 2 }) }))
      .toBeInTheDocument()
    expect(screen.getByText('וים קלאבס')).toBeInTheDocument()
    expect(screen.queryByText('שופרסל')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: t('transactions.standingOrdersOnly') }))
    expect(onStandingOrders).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('shows the standing-order spend beside the box while only standing orders of every category are listed', () => {
    const gym: Transaction = { ...row, id: 't3', merchant: 'וים קלאבס', standingOrder: true }
    const props = {
      events: [batch(row, gym)], expected: [], totals: { ...totals, standingOrders: '1308.00' },
      onRecategorize: null, onStandingOrders: vi.fn(), inProgress: false, picks: 1,
    }
    const spend = () =>
      screen.getByText(t('transactions.standingOrdersOnly')).closest('label')!.nextElementSibling
    const { rerender } = render(<TransactionsSection {...props} category={null} standingOrders />)
    expect(spend()).toHaveTextContent(shekels('1308'))
    expect(spend()).toHaveClass('summary')
    expect(spend()!.previousSibling).toHaveTextContent(':')

    rerender(<TransactionsSection {...props} category={null} standingOrders={false} />)
    expect(spend()).not.toHaveTextContent(shekels('1308'))
    rerender(<TransactionsSection {...props} category="dining" standingOrders />)
    expect(spend()).not.toHaveTextContent(shekels('1308'))
  })

  it('unfolds once when a low-confidence row arrives while the review is in progress', () => {
    const props = {
      expected: [], totals: null, onRecategorize: null, category: null, standingOrders: false,
      onStandingOrders: vi.fn(), inProgress: true, picks: 0,
    }
    const { rerender } = render(<TransactionsSection events={[batch(row)]} {...props} />)
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
      .toHaveAttribute('aria-expanded', 'false')

    const unsure: Transaction = { ...sameMerchant, confidence: 'low' }
    rerender(<TransactionsSection events={[batch(row), batch(unsure)]} {...props} />)
    const toggle = screen.getByRole('button', { name: t('transactions.title', { total: 2 }) })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(toggle)
    rerender(
      <TransactionsSection
        events={[batch(row), batch(unsure)]}
        {...props}
        inProgress={false}
      />,
    )
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 2 }) }))
      .toHaveAttribute('aria-expanded', 'false')
  })

  it('stays folded for low-confidence rows of a review that already ended', () => {
    render(
      <TransactionsSection
        events={[batch({ ...row, confidence: 'low' })]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress={false}
        picks={0}
      />,
    )
    expect(screen.getByRole('button', { name: t('transactions.title', { total: 1 }) }))
      .toHaveAttribute('aria-expanded', 'false')
  })

  it('marks the confidence of a row the person overruled, without the low highlight', () => {
    const unsure: Transaction = { ...row, confidence: 'low' }
    render(
      <TransactionsSection
        events={[batch(unsure)]}
        expected={[]}
        totals={{ ...totals, chosen: { amex: ['t1'] } }}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress={false}
        picks={1}
      />,
    )
    const cell = screen.getByRole('cell', { name: t('transactions.overruled', { confidence: t('confidence.low') }) })
    expect(cell).not.toHaveClass('confidence-low')
  })

  it('lists the expected rows of a review whose only card agent was skipped, folded', () => {
    const gym: Transaction = { ...row, id: 'expected-g1', merchant: 'וים קלאבס', standingOrder: true }
    render(
      <TransactionsSection
        events={[]}
        expected={[gym]}
        totals={totals}
        onRecategorize={vi.fn()}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress={false}
        picks={0}
      />,
    )
    const toggle = screen.getByRole('button', { name: t('transactions.title', { total: 1 }) })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(screen.getByText('וים קלאבס').closest('tr')).toHaveClass('expected')
  })

  it('highlights a merchant under the pointer in each of its rows, when it has several', () => {
    const other: Transaction = { ...row, id: 't3', merchantKey: 'gett', merchant: 'Gett' }
    render(
      <TransactionsSection
        events={[batch(row, sameMerchant, other)]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress={false}
        picks={1}
      />,
    )
    const [first, second] = screen.getAllByText('שופרסל').map((cell) => cell.closest('td')!)
    const gett = screen.getByText('Gett').closest('td')!

    fireEvent.mouseEnter(first)
    expect(first).toHaveClass('same-merchant')
    expect(second).toHaveClass('same-merchant')
    expect(gett).not.toHaveClass('same-merchant')
    expect(first.closest('tr')).not.toHaveClass('same-merchant')

    fireEvent.mouseLeave(first)
    expect(first).not.toHaveClass('same-merchant')

    fireEvent.mouseEnter(gett)
    expect(gett).not.toHaveClass('same-merchant')
  })

  it('renders nothing before any row arrives', () => {
    const { container } = render(
      <TransactionsSection
        events={[]}
        expected={[]}
        totals={null}
        onRecategorize={null}
        category={null}
        standingOrders={false}
        onStandingOrders={vi.fn()}
        inProgress
        picks={0}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
