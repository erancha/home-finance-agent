import { useTranslation } from 'react-i18next'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import type { PieLabelRenderProps } from 'recharts'
import type { CategoryTotal } from '../../api/types.ts'
import { formatShekels, formatShekelsSum } from '../../format.ts'
import { categoryDescription, categoryName, lineOf } from '../../i18n/index.ts'

interface Props {
  /** One per category; a group of categories in `config/categories.json` is shown as one line. */
  totals: CategoryTotal[]
  standingOrders: string
  /** The totals count the charges a mid-month review still expects. */
  withExpected: boolean
  /** The category whose transactions are shown; null shows all. */
  selected: string | null
  onSelect: (category: string | null) => void
  onSelectStandingOrders: () => void
}

// Slots of the categorical palette in global.css (--series-1 ...). Slices past the last slot share
// the --series-rest gray rather than reusing a hue, so no two colored slices look alike.
const PALETTE_SLOTS = 7

// A slice narrower than this share of the pie has no room for its percentage.
const MIN_LABELED_SHARE = 0.1
// Where a slice's percentage sits between the pie's center (0) and its edge (1).
const SHARE_LABEL_RADIUS = 0.65

interface Slice {
  total: CategoryTotal
  spent: number
  share: number
  color: string
}

// A group's line sums its categories' spend and limits, in its first category's place; it has no
// limit only when none of them has one. The review keeps every category apart, so grouping is the
// page's own and reaches every review, however old.
function linesOf(totals: CategoryTotal[]): CategoryTotal[] {
  const lines = new Map<string, { spent: number; limit: number | null }>()
  for (const total of totals) {
    const line = lineOf(total.category)
    const earlier = lines.get(line) ?? { spent: 0, limit: null }
    const limit = total.limit === null ? null : Number(total.limit)
    lines.set(line, {
      spent: earlier.spent + Number(total.spent),
      limit: limit === null ? earlier.limit : (earlier.limit ?? 0) + limit,
    })
  }
  return [...lines].map(([category, { spent, limit }]) => ({
    category,
    spent: spent.toFixed(2),
    limit: limit === null ? null : limit.toFixed(2),
    over: limit !== null && spent > limit,
  }))
}

// A pie can only show positive spend: a category with nothing spent, or with refunds outweighing
// its charges, stays in the legend without a slice. Largest slices take the palette's first slots.
function slicesOf(totals: CategoryTotal[]): Slice[] {
  const positive = totals.filter((total) => Number(total.spent) > 0)
  const sum = positive.reduce((acc, total) => acc + Number(total.spent), 0)
  return positive
    .map((total) => ({ total, spent: Number(total.spent) }))
    .sort((a, b) => b.spent - a.spent)
    .map((slice, index) => ({
      ...slice,
      share: slice.spent / sum,
      color: index < PALETTE_SLOTS ? `var(--series-${index + 1})` : 'var(--series-rest)',
    }))
}

function amountLabel(total: CategoryTotal): string {
  const spent = formatShekels(total.spent)
  return total.limit === null ? spent : `${spent} / ${formatShekels(total.limit)}`
}

function shareLabel(share: number): string {
  return `${(share * 100).toFixed(1)}%`
}

function sliceSummary(slice: Slice): string {
  return `${categoryName(slice.total.category)} ${amountLabel(slice.total)} (${shareLabel(slice.share)})`
}

// Recharts measures angles in degrees, counterclockwise from three o'clock, on a y axis that grows
// downward.
function ShareOnSlice({ cx, cy, startAngle, endAngle, outerRadius, payload }: PieLabelRenderProps) {
  const slice: Slice = payload
  if (slice.share < MIN_LABELED_SHARE) return null
  const angle = (-(startAngle + endAngle) / 2) * (Math.PI / 180)
  const radius = outerRadius * SHARE_LABEL_RADIUS
  return (
    <text
      className="slice-share"
      x={cx + radius * Math.cos(angle)}
      y={cy + radius * Math.sin(angle)}
      textAnchor="middle"
      dominantBaseline="central"
    >
      {shareLabel(slice.share)}
    </text>
  )
}

function SliceTooltip({ active, payload }: { active?: boolean; payload?: { payload: Slice }[] }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip">{sliceSummary(payload[0].payload)}</div>
}

export function TotalsChart({
  totals,
  standingOrders,
  withExpected,
  selected,
  onSelect,
  onSelectStandingOrders,
}: Props) {
  const { t } = useTranslation()
  const lines = linesOf(totals)
  const slices = slicesOf(lines)
  const sliceByCategory = new Map(slices.map((slice) => [slice.total.category, slice]))
  // The legend follows the slices from largest down, then lists the categories without one.
  const legend = [
    ...slices.map((slice) => slice.total),
    ...lines.filter((total) => !sliceByCategory.has(total.category)),
  ]
  return (
    <section>
      <h2>
        <button
          type="button"
          className="heading-button"
          aria-pressed={selected === null}
          onClick={() => onSelect(null)}
        >
          {t('totals.title')}
        </button>
      </h2>
      <p className="muted">
        {selected === null
          ? t('totals.choose')
          : t('totals.showing', { category: categoryName(selected) })}
      </p>
      <div className="totals">
        {slices.length > 0 && (
          <div
            className="totals-pie"
            role="img"
            aria-label={t('totals.pie', { summary: slices.map(sliceSummary).join(', ') })}
          >
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="spent"
                  nameKey={(slice: Slice) => categoryName(slice.total.category)}
                  innerRadius={0}
                  outerRadius="90%"
                  stroke="var(--bg)"
                  strokeWidth={2}
                  isAnimationActive={false}
                  label={ShareOnSlice}
                  labelLine={false}
                  cursor="pointer"
                  onClick={(_, index) => onSelect(slices[index].total.category)}
                >
                  {slices.map((slice) => (
                    <Cell
                      key={slice.total.category}
                      fill={slice.color}
                      fillOpacity={selected === null || selected === slice.total.category ? 1 : 0.35}
                    />
                  ))}
                </Pie>
                <Tooltip content={<SliceTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
        {/* The legend scrolls on its own when it is wider than the screen, never the page. */}
        <div className="legend-scroll">
          <table className="totals-legend">
            <thead>
              <tr>
                <th>{t('totals.category')}</th>
                <th className="num">{t('totals.spent')}</th>
                <th className="slash">/</th>
                <th className="budget">{t('totals.budget')}</th>
                <th className="num">{t('totals.share')}</th>
              </tr>
            </thead>
            <tbody>
              {legend.map((total) => {
                const slice = sliceByCategory.get(total.category)
                const spent = formatShekels(total.spent)
                return (
                  // A click anywhere on the row filters by its category; the button inside keeps
                  // the filter reachable by keyboard, its click reaching the row.
                  <tr
                    key={total.category}
                    className={total.over ? 'legend-row over' : 'legend-row'}
                    onClick={() => onSelect(total.category)}
                  >
                    <td>
                      <span className="chip" style={slice && { background: slice.color }} />{' '}
                      <button
                        type="button"
                        className="legend-button"
                        aria-pressed={selected === total.category}
                        title={categoryDescription(total.category)}
                      >
                        {categoryName(total.category)}
                      </button>
                    </td>
                    {/* Spent and budget sit in cells of their own, each aligned toward the slash
                        between them, so the slashes of every row line up. */}
                    <td className="num">
                      {Number(total.spent) === 0 ? spent : <strong>{spent}</strong>}
                    </td>
                    <td className="slash">{total.limit !== null && '/'}</td>
                    <td className="num budget">
                      {total.limit === null ? (
                        <span className="muted">{t('totals.noLimit')}</span>
                      ) : (
                        formatShekels(total.limit)
                      )}
                    </td>
                    <td className="num muted">{slice && shareLabel(slice.share)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">
                  {withExpected ? t('totals.totalWithExpected') : t('totals.total')}
                </th>
                <td className="num summary">
                  {formatShekelsSum(totals.map((total) => total.spent))}
                </td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <p>
        <button type="button" className="legend-button link" onClick={onSelectStandingOrders}>
          {t('totals.standingOrders')}
        </button>
        {': '}
        <strong className="summary">{formatShekels(standingOrders)}</strong>{' '}
        <span className="muted">{t('totals.acrossCategories')}</span>
      </p>
    </section>
  )
}
