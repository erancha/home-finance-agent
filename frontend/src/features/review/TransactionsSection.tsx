import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CollapsibleSection } from '../../components/CollapsibleSection.tsx'
import type {
  MerchantCategories,
  ReviewEvent,
  TotalsData,
  Transaction,
} from '../../api/types.ts'
import { formatDate, formatShekels } from '../../format.ts'
import { categoriesOf, categoryName } from '../../i18n/index.ts'
import { installmentEndClass, transactionDetails } from './transactionDetails.ts'

/** A "continue" can resend rows already shown, so rows are unique by agent and id. */
export function uniqueTransactions(events: ReviewEvent[]): Transaction[] {
  const rows = new Map<string, Transaction>()
  for (const event of events) {
    if (event.type !== 'transactions.batch') continue
    for (const row of event.data.transactions) rows.set(`${row.agent}\u0000${row.id}`, row)
  }
  return [...rows.values()]
}

/** Orders rows by purchase date across card agents; agent and id break ties, so the order does not
 * depend on which agent's stream arrived first. */
function byPurchaseDate(a: Transaction, b: Transaction): number {
  return (
    a.transactionDate.localeCompare(b.transactionDate) ||
    a.agent.localeCompare(b.agent) ||
    a.id.localeCompare(b.id)
  )
}

interface Props {
  events: ReviewEvent[]
  /** Charges the month still expects; listed first, never recategorized. */
  expected: Transaction[]
  /** The latest totals; each row shows the category they counted it under, once they exist. */
  totals: TotalsData | null
  /** Set while the review is finished and idle; resolves to whether the server accepted. */
  onRecategorize: ((categories: MerchantCategories) => Promise<boolean>) | null
  /** Only rows counted under this totals line, a category or a group, are listed; null lists
   * all. */
  category: string | null
  /** Only standing-order rows are listed. */
  standingOrders: boolean
  onStandingOrders: (only: boolean) => void
  /** The review is still running or waiting in this page, not reopened after it ended. */
  inProgress: boolean
  /** Counts the choices made in the totals; each one unfolds the section. */
  picks: number
}

/** The charges still expected, when shown, then every row the card agents sent, each group by
 * purchase date; folded so the long list does not push the totals down. */
export function TransactionsSection({
  events,
  expected,
  totals,
  onRecategorize,
  category,
  standingOrders,
  onStandingOrders,
  inProgress,
  picks,
}: Props) {
  const { t } = useTranslation()
  const [pending, setPending] = useState<MerchantCategories>({})
  const [applying, setApplying] = useState(false)
  // Counts the category changes; each one remounts the apply button so it takes focus and its
  // edge sweep starts over.
  const [edits, setEdits] = useState(0)
  // Latched: the first low-confidence row seen while the review is in progress unfolds the
  // section once; folding it afterwards, or the review ending, does not reopen or close it.
  const [unfoldedForLow, setUnfoldedForLow] = useState(false)
  // The merchant key under the pointer; the merchant is highlighted in each of its listed rows,
  // when there are several.
  const [hoveredMerchant, setHoveredMerchant] = useState<string | null>(null)
  const all = uniqueTransactions(events)
  if (!unfoldedForLow && inProgress && all.some((row) => row.confidence === 'low')) {
    setUnfoldedForLow(true)
  }
  const isExpected = new Set(expected)
  const rows = [...[...expected].sort(byPurchaseDate), ...[...all].sort(byPurchaseDate)]
  if (rows.length === 0) return null
  // A row streamed after the latest totals is not counted yet and shows the card's category.
  const counted = (row: Transaction) => totals?.categories[row.agent]?.[row.id] ?? row.category
  const chosen = (row: Transaction) => totals?.chosen[row.agent]?.includes(row.id) === true
  const transactions = rows.filter(
    (row) =>
      (category === null || categoriesOf(category).includes(counted(row))) &&
      (!standingOrders || row.standingOrder),
  )
  const filters = [
    category === null ? null : categoryName(category),
    standingOrders ? t('transactions.standingOrders') : null,
  ].filter((f) => f !== null)
  const title =
    filters.length === 0
      ? t('transactions.title', { total: rows.length })
      : t('transactions.titleFiltered', {
          filters: filters.join(', '),
          shown: transactions.length,
          total: rows.length,
        })
  const hoveredRepeats =
    transactions.filter((row) => row.merchantKey === hoveredMerchant).length > 1
  const editable = onRecategorize !== null && totals !== null && !applying
  const changed = Object.keys(pending).length

  async function apply() {
    if (onRecategorize === null) return
    setApplying(true)
    if (await onRecategorize(pending)) setPending({})
    setApplying(false)
  }

  return (
    <CollapsibleSection
      key={`${picks}:${unfoldedForLow}`}
      title={title}
      defaultCollapsed={picks === 0 && !unfoldedForLow}
    >
      <label>
        <input
          type="checkbox"
          checked={standingOrders}
          onChange={(e) => onStandingOrders(e.target.checked)}
        />{' '}
        {t('transactions.standingOrdersOnly')}
      </label>
      {/* The totals sum the standing orders of every category, so the sum is shown only while
          exactly those rows are listed. */}
      {standingOrders && category === null && totals !== null && (
        <>
          {': '}
          <strong className="summary">{formatShekels(totals.standingOrders)}</strong>
        </>
      )}
      {editable && (
        <p className="muted">
          {t('transactions.recategorizeHint')}
        </p>
      )}
      <div className="table-scroll">
        <table className="transactions" aria-label={t('transactions.table')}>
          <thead>
            <tr>
              <th>{t('transactions.columns.date')}</th>
              <th>{t('transactions.columns.agent')}</th>
              <th>{t('transactions.columns.merchant')}</th>
              <th>{t('transactions.columns.amount')}</th>
              <th>{t('transactions.columns.details')}</th>
              <th>{t('transactions.columns.category')}</th>
              <th>{t('transactions.columns.confidence')}</th>
            </tr>
          </thead>
          <tbody>
            {transactions.map((row) => (
              <tr
                key={`${row.agent}/${row.id}`}
                className={isExpected.has(row) ? 'expected' : undefined}
              >
                <td>{formatDate(row.transactionDate)}</td>
                <td>{row.agent}</td>
                <td
                  className={
                    hoveredRepeats && row.merchantKey === hoveredMerchant
                      ? 'merchant same-merchant'
                      : 'merchant'
                  }
                  onMouseEnter={() => setHoveredMerchant(row.merchantKey)}
                  onMouseLeave={() => setHoveredMerchant(null)}
                  title={row.rawMerchant !== row.merchant ? row.rawMerchant : undefined}
                >
                  <bdi>{row.merchant}</bdi>
                </td>
                <td>{formatShekels(row.amount)}</td>
                <td className={installmentEndClass(row)}>
                  {[isExpected.has(row) ? t('transactions.expected') : '', transactionDetails(row)]
                    .filter((part) => part !== '')
                    .join(', ')}
                </td>
                <td>
                  {editable && !isExpected.has(row) ? (
                    <select
                      aria-label={t('transactions.categoryFor', {
                        merchant: row.merchant,
                        date: formatDate(row.transactionDate),
                      })}
                      value={pending[row.merchantKey] ?? counted(row)}
                      onChange={(e) => {
                        setPending((current) => ({ ...current, [row.merchantKey]: e.target.value }))
                        setEdits((count) => count + 1)
                      }}
                    >
                      {counted(row) === 'uncategorized' && (
                        <option value="uncategorized" disabled>
                          {categoryName('uncategorized')}
                        </option>
                      )}
                      {totals.options.map((option) => (
                        <option key={option} value={option}>
                          {categoryName(option)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    categoryName(counted(row))
                  )}
                </td>
                {chosen(row) ? (
                  <td>
                    {t('transactions.overruled', { confidence: t(`confidence.${row.confidence}`) })}
                  </td>
                ) : (
                  <td className={`confidence-${row.confidence}`}>
                    {t(`confidence.${row.confidence}`)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {onRecategorize !== null && (
        <button
          key={edits}
          type="button"
          className={changed > 0 ? 'border-sweep' : undefined}
          autoFocus={edits > 0}
          disabled={changed === 0 || applying}
          onClick={apply}
        >
          {changed === 0
            ? t('transactions.apply')
            : changed === 1
              ? t('transactions.applyOne')
              : t('transactions.applyMany', { n: changed })}
        </button>
      )}
    </CollapsibleSection>
  )
}
