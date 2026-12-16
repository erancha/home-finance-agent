/**
 * The first page of a generic card statement, drawn from the fixture's rows of one agent, so the
 * viewer sees what kind of file the card's website hands out. It is captioned as a sample and
 * carries nothing of a card provider's design.
 */
import type { Transaction } from '../api/types.ts'
import { formatDate, formatShekels } from '../format.ts'
import { DEMO_TEXT } from './strings.ts'

const TEXT = DEMO_TEXT.statement
/** As many rows as fit a page at the card's size. */
const ROWS_SHOWN = 8

export function StatementPreview({ agent, rows }: { agent: string; rows: Transaction[] }) {
  const shown = rows.slice(0, ROWS_SHOWN)
  return (
    <figure className="statement-preview">
      <div className="statement-page">
        <header>
          <strong>{agent}</strong>
          <span>{TEXT.month}</span>
          <span>{TEXT.card}</span>
        </header>
        <table>
          <thead>
            <tr>
              {TEXT.columns.map((column) => (
                <th key={column}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id}>
                <td>{formatDate(row.transactionDate)}</td>
                <td>
                  <bdi>{row.rawMerchant}</bdi>
                </td>
                <td>{formatShekels(row.amount)}</td>
                <td>
                  {row.installment === null
                    ? ''
                    : `${row.installment.number}/${row.installment.total}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > shown.length && (
          <p className="muted">{TEXT.more(rows.length - shown.length)}</p>
        )}
      </div>
      <figcaption>{TEXT.caption}</figcaption>
    </figure>
  )
}
