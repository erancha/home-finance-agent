/**
 * The recorded run the demo replays, as scripts/tools/demo-fixture.sh writes it: what the
 * backend answered at each step of one December review, typed with the app's own API types so a
 * changed contract fails the type check.
 */
import type { ExpectedData, MonthView, SequencedEvent, Transaction, User } from '../api/types.ts'

/** A write of the run, as the page sends it and as the backend answered it. */
export interface RecordedWrite {
  method: 'POST'
  path: string
  body: unknown
  status: number
  response: unknown
}

/**
 * One step of the run: the write that opens it (none for the page before the start), the events
 * the backend appended after it, and the reads as they answered once those events were in.
 */
export interface FixtureStep {
  write: RecordedWrite | null
  events: SequencedEvent[]
  month: MonthView
  /** Present only while the review is finished, as the backend refuses it otherwise. */
  expected: ExpectedData | null
}

export interface Fixture {
  /** When the run starts, and when cal's statement arrives, three days later. */
  recordedAt: string
  laterAt: string
  user: User
  authConfig: { clientId: string }
  agents: string[]
  month: string
  reviewId: string
  /** Agent to its statements page, as the agent's questions link it. */
  links: Record<string, string>
  /** Agent to the statement file its page loads and the rows the statement holds. */
  statements: Record<string, { fileName: string; rows: Transaction[] }>
  steps: FixtureStep[]
}

/** The JSON as the fixture's type, after checking the parts the demo indexes by. */
export function assertFixture(json: unknown): Fixture {
  const fixture = json as Fixture
  if (fixture.steps.length < 2 || fixture.steps[0].write !== null) {
    throw new Error('The fixture has no run: its first step must be the page before the start')
  }
  for (const agent of fixture.agents) {
    if (fixture.links[agent] === undefined || fixture.statements[agent] === undefined) {
      throw new Error(`The fixture has no statements page or statement for ${agent}`)
    }
  }
  return fixture
}
