import type { Transaction } from '../../api/types.ts'
import { formatAmount } from '../../format.ts'
import { i18n } from '../../i18n/index.ts'

/** What the statement says beyond date, text and amount, e.g. "10 USD, 2 of 3, abroad", in the
 * current language; the caller re-renders on a language switch. */
export function transactionDetails(t: Transaction): string {
  const details: string[] = []
  if (t.originalAmount !== null) {
    details.push(`${formatAmount(t.originalAmount)} ${t.originalCurrency}`)
  }
  if (t.installment !== null) {
    details.push(i18n.t('details.installment', {
        number: t.installment.number,
        total: t.installment.total,
      }))
  }
  if (t.abroad) details.push(i18n.t('details.abroad'))
  if (t.standingOrder) details.push(i18n.t('details.standingOrder'))
  return details.join(', ')
}
