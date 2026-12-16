/**
 * The four acts of the recorded run as lists of steps, which the player performs on the real
 * page and on the card agents' pages beside it. The merchants asked about, the categories chosen
 * and the row recategorized all come from the fixture's recorded writes, so the acts follow a
 * newly recorded run without an edit.
 *
 * Building blocks: the Step and DemoCard types, ActScript with the step the run stands at when
 * the act opens, and actsOf, which builds the four acts.
 */
import type { CategorizeQuestion } from '../api/types.ts'
import { formatDate } from '../format.ts'
import { categoryName, i18n, lineOf } from '../i18n/index.ts'
import type { Fixture } from './fixture.ts'
import { DEMO_TEXT } from './strings.ts'

export type Where = 'app' | 'agent'

/** A plain card the demo shows over the stage, standing in for what happens off the page. */
export type DemoCard =
  | { kind: 'google' }
  | { kind: 'source'; agent: string }
  | { kind: 'later' }

export type Step =
  | { do: 'signIn' }
  | { do: 'click'; role: 'button' | 'link' | 'checkbox'; name: string; in?: Where }
  | { do: 'choose'; label: string; value: string }
  | { do: 'file'; agent: string }
  | { do: 'see'; text: string; in?: Where }
  | { do: 'hold' }
  | { do: 'card'; card: DemoCard }
  | { do: 'panel'; agent: string | null }
  | { do: 'settle' }

export type Act = 1 | 2 | 3 | 4

export interface ActScript {
  act: Act
  title: string
  /** The run's step when the act opens, and whether the person is signed in by then. */
  startStep: number
  signedIn: boolean
  /** The card agents that hold the month's statement when the act opens. */
  loaded: string[]
  steps: Step[]
}

const t = (key: string, values: Record<string, unknown> = {}) => i18n.t(key, values)
const button = (name: string, where: Where = 'app'): Step => ({
  do: 'click',
  role: 'button',
  name,
  in: where,
})

/** The run's step whose write is the n-th one to that path suffix. */
function stepOf(fixture: Fixture, suffix: string, nth = 1): number {
  const found = fixture.steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => step.write?.path.endsWith(suffix))
  const hit = found[nth - 1]
  if (hit === undefined) throw new Error(`The fixture has no write #${nth} to ${suffix}`)
  return hit.index
}

/** The merchant questions posed by the step's events, and the category the next write chose. */
function answered(fixture: Fixture, step: number): Step[] {
  const posed = fixture.steps[step].events.findLast((e) => e.type === 'review.question')
  if (posed?.type !== 'review.question') throw new Error(`Step ${step} posed no question`)
  const body = fixture.steps[step + 1].write?.body as { answers: Record<string, string> }
  return posed.data.questions
    .filter((q): q is CategorizeQuestion => q.kind === 'categorize')
    .map((q) => ({
      do: 'choose',
      label: t('question.categoryFor', { merchant: q.merchant }),
      value: body.answers[q.id],
    }))
}

/** Every charge the run's card agents send, in arrival order. */
function rowsOf(fixture: Fixture) {
  return fixture.steps
    .flatMap((s) => s.events)
    .flatMap((e) => (e.type === 'transactions.batch' ? e.data.transactions : []))
}

/**
 * The totals line holding the recategorized merchant's first charge, the row control that moves
 * it, and the totals line it moves to.
 */
function recategorized(
  fixture: Fixture,
  step: number,
): { line: string; choose: Step; movedTo: string } {
  const body = fixture.steps[step].write?.body as { categories: Record<string, string> }
  const [[key, category]] = Object.entries(body.categories)
  const row = rowsOf(fixture).find((r) => r.merchantKey === key)
  if (row === undefined) throw new Error(`The fixture has no row of ${key}`)
  return {
    line: categoryName(lineOf(row.category)),
    movedTo: categoryName(lineOf(category)),
    choose: {
      do: 'choose',
      label: t('transactions.categoryFor', {
        merchant: row.merchant,
        date: formatDate(row.transactionDate),
      }),
      value: category,
    },
  }
}

export function actsOf(fixture: Fixture): ActScript[] {
  const [first, second] = fixture.agents
  // The answer that continues the first card and skips the second leaves the first's question.
  const merchantStep = stepOf(fixture, '/answers', 1)
  const recategorizeStep = stepOf(fixture, '/categories')
  const rescanStep = stepOf(fixture, '/rescan')
  const { line, choose, movedTo } = recategorized(fixture, recategorizeStep)
  const rows = rowsOf(fixture)
  const openStatements = (agent: string): Step => ({
    do: 'click',
    role: 'link',
    name: t('question.openStatements', { agent }),
  })
  const upload = (agent: string): Step[] => [
    { do: 'file', agent },
    button(DEMO_TEXT.agentPage.upload, 'agent'),
    { do: 'see', text: fixture.statements[agent].fileName, in: 'agent' },
    { do: 'hold' },
    { do: 'panel', agent: null },
  ]
  return [
    {
      act: 1,
      title: DEMO_TEXT.acts.start,
      startStep: 0,
      signedIn: false,
      loaded: [],
      steps: [
        { do: 'signIn' },
        { do: 'see', text: t('review.title') },
        button(t('month.start')),
        { do: 'settle' },
        { do: 'see', text: t('question.title') },
        { do: 'hold' },
      ],
    },
    {
      act: 2,
      title: DEMO_TEXT.acts.firstStatement(first),
      startStep: 1,
      signedIn: true,
      loaded: [],
      steps: [
        { do: 'card', card: { kind: 'source', agent: first } },
        openStatements(first),
        ...upload(first),
        button(t('question.action.skip', { agent: second })),
        { do: 'settle' },
        { do: 'see', text: t('question.intro') },
        { do: 'hold' },
      ],
    },
    {
      act: 3,
      title: DEMO_TEXT.acts.working(first),
      startStep: merchantStep,
      signedIn: true,
      loaded: [first],
      steps: [
        ...answered(fixture, merchantStep),
        button(t('question.continue')),
        { do: 'settle' },
        { do: 'see', text: t('review.skipped', { agents: second }) },
        { do: 'hold' },
        button(t('totals.standingOrders')),
        { do: 'hold' },
        button(line),
        choose,
        button(t('transactions.applyOne')),
        { do: 'settle' },
        // The line the charge left lists nothing now; the line it moved to shows it.
        button(movedTo),
        { do: 'hold' },
      ],
    },
    {
      act: 4,
      title: DEMO_TEXT.acts.later(second),
      startStep: recategorizeStep,
      signedIn: true,
      loaded: [first],
      steps: [
        { do: 'card', card: { kind: 'later' } },
        { do: 'card', card: { kind: 'source', agent: second } },
        { do: 'panel', agent: second },
        ...upload(second),
        button(t('review.rescan')),
        { do: 'settle' },
        ...answered(fixture, rescanStep),
        button(t('question.continue')),
        { do: 'settle' },
        // The totals' heading lists every charge again, cal's now among them.
        button(t('totals.title')),
        { do: 'hold' },
        // The progress folds once the review ends; unfolded, it shows the three days between.
        button(t('feed.title')),
        { do: 'see', text: t('feed.status.completed') },
        { do: 'hold' },
        // The run ends on the totals alone: the progress and the charges folded, the page at
        // its bottom.
        button(t('feed.title')),
        button(t('transactions.title', { total: rows.length })),
        { do: 'see', text: t('totals.standingOrders') },
        { do: 'hold' },
      ],
    },
  ]
}
