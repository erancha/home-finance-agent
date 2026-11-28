import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { t } from 'i18next'
import type { MonthView } from '../../api/types.ts'
import { MonthPicker, currentMonth } from './MonthPicker.tsx'

const free: MonthView = {
  month: '2026-10', review: null, limit: 3, startsLeft: 2, nextStart: null,
}
const reviewed: MonthView = { ...free, review: { id: 'r1', status: 'completed' } }

function renderPicker(
  view: MonthView | null, clearable = true, agents: string[] | null = ['amex'],
) {
  const handlers = { onMonth: vi.fn(), onStart: vi.fn(), onClear: vi.fn() }
  render(
    <MonthPicker
      month="2026-10"
      view={view}
      clearable={clearable}
      busy={false}
      agents={agents}
      {...handlers}
    />,
  )
  return handlers
}

describe('MonthPicker', () => {
  it('defaults to the current month, the billing month of the latest statement', () => {
    expect(currentMonth(new Date(2026, 9, 13))).toBe('2026-10')
    expect(currentMonth(new Date(2027, 0, 1))).toBe('2027-01')
  })

  it('offers Start for a month without a review, counting the starts left', async () => {
    const { onStart } = renderPicker(free)
    expect(screen.getByLabelText(t('month.billingMonth'))).toHaveAccessibleDescription(
      /החודש שבו הכרטיס מחויב/,
    )
    expect(screen.getByText(t('month.startsLeft', { left: 2, limit: 3 }))).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: t('month.start') }))
    expect(onStart).toHaveBeenCalledOnce()
  })

  it('shows only that no card agent is connected, with no month to pick', () => {
    renderPicker(free, true, [])
    expect(screen.getByRole('status')).toHaveTextContent(t('month.noAgents'))
    expect(screen.queryByLabelText(t('month.billingMonth'))).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(/סקירות בכל 24 שעות/)).toBeNull()
  })

  it('names the connected card agents', () => {
    renderPicker(free, true, ['amex', 'visa'])
    expect(screen.getByText(t('month.registeredAgents', { agents: 'amex, visa' }))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('month.start') })).toBeEnabled()
  })

  it('offers no Start before the agents were read', () => {
    renderPicker(free, true, null)
    expect(screen.getByRole('button', { name: t('month.start') })).toBeDisabled()
  })

  it('offers no Start before the month was read', () => {
    renderPicker(null)
    expect(screen.getByRole('button', { name: t('month.start') })).toBeDisabled()
  })

  it('says when the next start is allowed once none are left', () => {
    renderPicker({ ...free, startsLeft: 0, nextStart: '2026-10-15T09:30:00+00:00' })
    expect(screen.getByRole('button', { name: t('month.start') })).toBeDisabled()
    expect(screen.getByText(/נוצלו כל 3 הסקירות של 24 השעות האחרונות/)).toBeInTheDocument()
  })

  it('offers Clear instead of Start for a month that has its review', async () => {
    const { onClear } = renderPicker(reviewed)
    expect(screen.queryByRole('button', { name: t('month.start') })).toBeNull()
    expect(screen.getByText(t('month.hasReview'))).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: t('month.clear') }))
    expect(onClear).toHaveBeenCalledOnce()
  })

  it('holds Clear while the review runs', () => {
    renderPicker({ ...reviewed, review: { id: 'r1', status: 'running' } }, false)
    expect(screen.getByRole('button', { name: t('month.clear') })).toBeDisabled()
    expect(screen.queryByText(t('month.hasReview'))).toBeNull()
  })

  it('reports the picked month', () => {
    const { onMonth } = renderPicker(free)
    fireEvent.change(screen.getByLabelText(t('month.billingMonth')), { target: { value: '2026-09' } })
    expect(onMonth).toHaveBeenCalledExactlyOnceWith('2026-09')
  })
})
