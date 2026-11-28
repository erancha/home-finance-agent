import { useTranslation } from 'react-i18next'
import type { MonthView } from '../../api/types.ts'
import { formatTimestamp } from '../../format.ts'
import { i18n } from '../../i18n/index.ts'

/** Reviews are by billing month, so the latest statement is the one charged this month. */
export function currentMonth(today: Date): string {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
}

/** None while the month's review runs: the disabled Clear button already says it must wait. */
function monthNote(view: MonthView, clearable: boolean): string | null {
  if (view.review !== null) return clearable ? i18n.t('month.hasReview') : null
  if (view.nextStart !== null) {
    return i18n.t('month.limitUsed', { limit: view.limit, time: formatTimestamp(view.nextStart) })
  }
  return i18n.t('month.startsLeft', { left: view.startsLeft, limit: view.limit })
}

interface Props {
  month: string
  /** What the server says of the month; null until it answered. */
  view: MonthView | null
  clearable: boolean
  busy: boolean
  /** The connected card agents' names; null until the server answered, empty when none is. */
  agents: string[] | null
  onMonth: (month: string) => void
  onStart: () => void
  onClear: () => void
}

/**
 * A month holds one review: Start is offered while it has none and a card agent is connected, and
 * Clear once it has. Without a card agent there is nothing to pick, so only that fact is shown.
 */
export function MonthPicker({
  month, view, clearable, busy, agents, onMonth, onStart, onClear,
}: Props) {
  const { t } = useTranslation()
  if (agents !== null && agents.length === 0) {
    return <p role="status" className="muted">{t('month.noAgents')}</p>
  }
  const connected = agents !== null
  return (
    <form
      className="month-picker"
      onSubmit={(e) => {
        e.preventDefault()
        onStart()
      }}
    >
      {connected && <p className="muted">{t('month.registeredAgents', { agents: agents.join(', ') })}</p>}
      <label>
        {t('month.billingMonth')}
        <input
          type="month"
          value={month}
          onChange={(e) => onMonth(e.target.value)}
          aria-describedby="billing-month-hint"
          required
        />
      </label>
      {view !== null && view.review !== null ? (
        <button type="button" className="secondary" disabled={busy || !clearable} onClick={onClear}>
          {t('month.clear')}
        </button>
      ) : (
        <button
          type="submit"
          disabled={busy || view === null || view.nextStart !== null || !connected}
        >
          {t('month.start')}
        </button>
      )}
      <p id="billing-month-hint" className="muted">
        {t('month.hint')}
      </p>
      {view !== null && monthNote(view, clearable) !== null && (
        <p className="muted">{monthNote(view, clearable)}</p>
      )}
    </form>
  )
}
