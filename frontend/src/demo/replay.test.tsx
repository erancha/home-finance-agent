import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { STORAGE_KEY } from '../i18n/index.ts'
import { DemoApp } from './DemoApp.tsx'
import { assertFixture } from './fixture.ts'
import recorded from './fixture.json'
import type { Pace } from './pace.ts'
import { DEMO_TEXT } from './strings.ts'

const fixture = assertFixture(recorded)
const ZERO_PACE: Pace = {
  clickMs: 0,
  eventMs: 0,
  signInMs: 0,
  cardMs: 0,
  uploadMs: 0,
  resultMs: 0,
}
/**
 * The real time a whole run at zero pace stays well within: it takes some 14 s alone, and more than
 * twice that while the gate runs the other suites beside it.
 */
const RUN_MS = 60_000

const appRoot = () => {
  const root = document.querySelector<HTMLElement>('.demo-app')
  if (root === null) throw new Error('The demo page is not rendered')
  return root
}
const stage = () => document.querySelector<HTMLElement>('.demo-stage')!

/** Records, in order, each milestone the page reaches after the one before it. */
function watchMilestones(milestones: Array<[string, () => boolean]>) {
  const reached: string[] = []
  const check = () => {
    while (reached.length < milestones.length && milestones[reached.length][1]()) {
      reached.push(milestones[reached.length][0])
    }
  }
  const observer = new MutationObserver(check)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  return { reached, stop: () => observer.disconnect() }
}

const shows = (text: string) => () => appRoot().textContent.includes(text)
const [first, second] = fixture.agents

test('plays all four acts to the end, in Hebrew whatever language the visitor chose', async () => {
  localStorage.setItem(STORAGE_KEY, 'en')
  const milestones = watchMilestones([
    ['both cards ask for their statement', shows(`פתיחת עמוד דפי החשבון של ${second}`)],
    [`${first}'s statement loaded`, () => document.body.textContent.includes(
      fixture.statements[first].fileName,
    )],
    [`${second} skipped`, shows(`דולגו: ${second}`)],
    ['the review completes', shows('הסקירה הושלמה')],
  ])
  render(<DemoApp fixture={fixture} pace={ZERO_PACE} autoplay />)

  await waitFor(() => expect(stage()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  milestones.stop()

  expect(screen.queryByRole('alert')).toBeNull()
  expect(milestones.reached).toEqual([
    'both cards ask for their statement',
    `${first}'s statement loaded`,
    `${second} skipped`,
    'the review completes',
  ])
  expect(document.documentElement.lang).toBe('he')
  expect(screen.getByRole('button', { name: DEMO_TEXT.bar.replay })).toBeEnabled()
  localStorage.removeItem(STORAGE_KEY)
}, RUN_MS)

test('holds the stage while playing and leaves the bar live', async () => {
  render(<DemoApp fixture={fixture} pace={{ ...ZERO_PACE, signInMs: 50, cardMs: 50 }} autoplay />)
  expect(stage()).toHaveClass('demo-held')

  fireEvent.click(screen.getByRole('button', { name: DEMO_TEXT.bar.pause }))
  expect(screen.getByRole('button', { name: DEMO_TEXT.bar.resume })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: DEMO_TEXT.bar.resume }))

  await waitFor(() => expect(stage()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  expect(screen.getByText(/ \/ /).textContent).toMatch(/^(\d+:\d\d) \/ \1$/)
}, RUN_MS)

test('a jump to the last act plays it from its opening', async () => {
  render(<DemoApp fixture={fixture} pace={ZERO_PACE} autoplay />)
  fireEvent.click(screen.getByRole('button', { name: DEMO_TEXT.bar.next }))
  fireEvent.click(screen.getByRole('button', { name: DEMO_TEXT.bar.next }))
  fireEvent.click(screen.getByRole('button', { name: DEMO_TEXT.bar.next }))

  await waitFor(() => expect(stage()).not.toHaveClass('demo-held'), { timeout: RUN_MS })
  expect(screen.queryByRole('alert')).toBeNull()
  // The run ends on the totals alone, with the progress and the charges folded.
  for (const name of ['התקדמות', /^עסקאות גולמיות \(\d+\)$/]) {
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false')
  }
}, RUN_MS)
