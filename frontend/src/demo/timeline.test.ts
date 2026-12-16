import { expect, test } from 'vitest'
import { DEMO_SECONDS } from '../features/landing/Landing.tsx'
import { actsOf } from './acts.ts'
import { assertFixture } from './fixture.ts'
import recorded from './fixture.json'
import { PACE, START_RATE } from './pace.ts'
import { actLengths } from './timeline.ts'

const fixture = assertFixture(recorded)

test('every act has a length, and a settle counts the events of the write it waits on', () => {
  const acts = actsOf(fixture)
  const lengths = actLengths(acts, fixture, PACE)
  expect(lengths).toHaveLength(4)
  for (const length of lengths) expect(length).toBeGreaterThan(0)

  const withSlowEvents = actLengths(acts, fixture, { ...PACE, eventMs: PACE.eventMs + 1 })
  // Act 1 settles once, on the start, whose events are the first step's.
  expect(withSlowEvents[0] - lengths[0]).toBe(fixture.steps[1].events.length)
})

test('the acts open on steps that follow one another', () => {
  const starts = actsOf(fixture).map((act) => act.startStep)
  expect(starts).toEqual([...starts].sort((a, b) => a - b))
  expect(starts[0]).toBe(0)
})

test("the landing page's demo link names the run's length at the speed it starts at", () => {
  const total = actLengths(actsOf(fixture), fixture, PACE).reduce((sum, ms) => sum + ms, 0)
  expect(Math.round(total / START_RATE / 5000) * 5).toBe(DEMO_SECONDS)
})
