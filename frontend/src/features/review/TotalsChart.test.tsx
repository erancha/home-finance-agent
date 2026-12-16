import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { t } from 'i18next'
import type { ComponentProps } from 'react'
import { formatShekels } from '../../format.ts'
import { shekels } from '../../test/shekels.ts'
import { categoryDescription, categoryName } from '../../i18n/index.ts'
import { TotalsChart } from './TotalsChart.tsx'

const totals = [
  { category: 'transport', spent: '100.00', limit: '500.00', over: false },
  { category: 'groceries', spent: '1200.00', limit: '1000.00', over: true },
  { category: 'other', spent: '30.00', limit: null, over: false },
  { category: 'travel', spent: '0.00', limit: '800.00', over: false },
]

function chart(overrides: Partial<ComponentProps<typeof TotalsChart>> = {}) {
  return render(
    <TotalsChart
      totals={totals}
      standingOrders="0.00"
      withExpected={false}
      selected={null}
      onSelect={vi.fn()}
      onSelectStandingOrders={vi.fn()}
      {...overrides}
    />,
  )
}

function legendRow(category: string): HTMLElement {
  return screen.getByText(categoryName(category), { selector: '.totals-legend button' }).closest('tr')!
}

describe('TotalsChart', () => {
  it("ends the legend with the month's total, the categories added up", () => {
    chart()
    const row = screen.getByRole('rowheader', { name: t('totals.total') }).closest('tr')
    expect(row).toHaveTextContent(`${t('totals.total')}${shekels('1330')}`)
    expect(within(row!).getByText(shekels('1330'))).toHaveClass('summary')
  })

  it('shows housing and utilities as one line, their spend and budgets summed', () => {
    const onSelect = vi.fn()
    chart({
      onSelect,
      totals: [
        { category: 'utilities', spent: '2805.00', limit: '4500.00', over: false },
        { category: 'housing', spent: '2931.00', limit: '3000.00', over: false },
      ],
    })
    expect(screen.queryByText(categoryName('housing'))).toBeNull()
    expect(screen.queryByText(categoryName('utilities'))).toBeNull()
    expect(legendRow('home')).toHaveTextContent(`${shekels('5736')}/${shekels('7500')}`)
    expect(legendRow('home')).not.toHaveClass('over')
    fireEvent.click(legendRow('home'))
    expect(onSelect).toHaveBeenCalledWith('home')
  })

  it('names the total as including the expected charges when they are counted', () => {
    chart({ withExpected: true })
    expect(screen.getByRole('rowheader', { name: t('totals.totalWithExpected') }))
      .toBeInTheDocument()
  })

  it('explains each category in a tooltip on its name, as the contract defines it', () => {
    chart()
    expect(legendRow('groceries').querySelector('button'))
      .toHaveAttribute('title', categoryDescription('groceries'))
    expect(legendRow('travel').querySelector('button'))
      .toHaveAttribute('title', categoryDescription('travel'))
  })

  it('draws one slice per category with spend and summarizes them for assistive technology', () => {
    const { container } = chart()
    expect(container.querySelectorAll('.recharts-pie-sector')).toHaveLength(3)
    expect(screen.getByRole('img')).toHaveAccessibleName(
      t('totals.pie', {
        summary: [
          `${categoryName('groceries')} ${formatShekels('1200')} / ${formatShekels('1000')} (90.2%)`,
          `${categoryName('transport')} ${formatShekels('100')} / ${formatShekels('500')} (7.5%)`,
          `${categoryName('other')} ${formatShekels('30')} (2.3%)`,
        ].join(', '),
      }),
    )
  })

  it('writes the share on each slice of a tenth of the spend or more', () => {
    const { container } = chart({
      totals: [
        { category: 'groceries', spent: '890.00', limit: null, over: false },
        { category: 'transport', spent: '100.00', limit: null, over: false },
        { category: 'other', spent: '10.00', limit: null, over: false },
      ],
    })
    const labels = [...container.querySelectorAll('.totals-pie .slice-share')]
    expect(labels.map((label) => label.textContent)).toEqual(['89.0%', '10.0%'])
  })

  it('lists every category largest first, marking overruns, missing limits and slice-less rows', () => {
    const { container } = chart()
    const rows = [...container.querySelectorAll('.totals-legend tbody tr')]
    expect(rows.map((row) => row.querySelector('button')!.textContent))
      .toEqual(['groceries', 'transport', 'other', 'travel'].map(categoryName))
    expect(legendRow('groceries')).toHaveClass('over')
    expect(legendRow('groceries')).toHaveTextContent(`${shekels('1200')}/${shekels('1000')}`)
    expect(legendRow('groceries').querySelector('strong')).toHaveTextContent(shekels('1200'))
    expect(legendRow('transport')).not.toHaveClass('over')
    expect(legendRow('other')).toHaveTextContent(t('totals.noLimit'))
    expect(legendRow('travel')).not.toHaveTextContent('%')
  })

  it('shows the hovered slice with its amount and share', async () => {
    const { container } = chart()
    await userEvent.hover(container.querySelector('.recharts-pie-sector')!)
    expect(await screen.findByText(
      `${categoryName('groceries')} ${shekels('1200')} / ${shekels('1000')} (90.2%)`,
      { selector: '.chart-tooltip' }))
      .toBeInTheDocument()
  })

  it('draws no pie when nothing was spent', () => {
    chart({ totals: [totals[3]] })
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(legendRow('travel')).toHaveTextContent(`${shekels('0')}/${shekels('800')}`)
    expect(legendRow('travel').querySelector('strong')).toBeNull()
  })

  it('selects a category from its slice or legend entry, and all from the Totals heading', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const { container } = chart({ selected: 'transport', onSelect })
    expect(screen.getByRole('button', { name: categoryName('transport') })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(t('totals.showing', { category: categoryName('transport') }))).toBeInTheDocument()

    await user.click(container.querySelector('.recharts-pie-sector path')!)
    await user.click(screen.getByRole('button', { name: categoryName('other') }))
    await user.click(screen.getByRole('button', { name: t('totals.title') }))
    expect(onSelect.mock.calls).toEqual([['groceries'], ['other'], [null]])
  })

  it('selects a category from anywhere on its row, once per click or key press', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    chart({ onSelect })
    await user.click(within(legendRow('groceries')).getByText(shekels('1000')))
    screen.getByRole('button', { name: categoryName('transport') }).focus()
    await user.keyboard('{Enter}')
    expect(onSelect.mock.calls).toEqual([['groceries'], ['transport']])
  })

  it('shows the standing-order spend and selects its transactions', async () => {
    const onSelectStandingOrders = vi.fn()
    chart({ standingOrders: '1308.00', onSelectStandingOrders })
    expect(screen.getByText(t('totals.standingOrders')).closest('p')).toHaveTextContent(
      `${t('totals.standingOrders')}: ${shekels('1308')} ${t('totals.acrossCategories')}`,
    )
    expect(screen.getByText(shekels('1308'))).toHaveClass('summary')
    expect(screen.getByRole('button', { name: t('totals.standingOrders') })).toHaveClass('link')
    await userEvent.click(screen.getByRole('button', { name: t('totals.standingOrders') }))
    expect(onSelectStandingOrders).toHaveBeenCalledOnce()
  })
})
