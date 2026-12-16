import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createDemoClock } from './clock.ts'
import { assertFixture } from './fixture.ts'
import fixtureJson from './fixture.json'
import { PACE } from './pace.ts'
import { createDemoServer, sameJson, UNAVAILABLE_EVENT } from './server.ts'

const fixture = assertFixture(fixtureJson)
const review = `/api/reviews/${fixture.reviewId}`

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function server() {
  return createDemoServer(fixture, createDemoClock(), PACE)
}

const post = (path: string, body: unknown): RequestInit & { path: string } => ({
  path,
  method: 'POST',
  body: JSON.stringify(body),
})

async function send(s: ReturnType<typeof server>, request: RequestInit & { path: string }) {
  return s.fetch(request.path, request)
}

/** The step's write, as the page sends it. */
const stepWrite = (n: number) => {
  const write = fixture.steps[n].write
  if (write === null) throw new Error(`step ${n} has no write`)
  return post(write.path, write.body)
}

test('sameJson ignores the order of keys and nothing else', () => {
  expect(sameJson({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true)
  expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  expect(sameJson([1, 2], [2, 1])).toBe(false)
})

test('matches a write regardless of key order', async () => {
  const s = server()
  s.reset(1, true)
  const answers = fixture.steps[2].write?.body as { answers: Record<string, string> }
  const reversed = Object.fromEntries(Object.entries(answers.answers).reverse())

  const response = await send(s, post(`${review}/answers`, { answers: reversed }))

  expect(response.status).toBe(fixture.steps[2].write?.status)
  expect(s.cursor()).toBe(2)
})

test('an unexpected write is refused and announced', async () => {
  const s = server()
  s.reset(6, true)
  const announced = vi.fn()
  window.addEventListener(UNAVAILABLE_EVENT, announced)

  const response = await send(s, post(`${review}/rescan`, {}))

  expect(response.status).toBe(409)
  expect(announced).toHaveBeenCalledTimes(1)
  expect(s.cursor()).toBe(6)
  window.removeEventListener(UNAVAILABLE_EVENT, announced)
})

test("emits a write's events one by one on the demo clock", async () => {
  const s = server()
  s.reset(0, true)
  const source = new s.EventSource(`${review}/events`)
  const seen: number[] = []
  for (const type of ['agent.discovered', 'agent.status', 'review.status']) {
    source.addEventListener(type, (event) => seen.push(Number(event.lastEventId)))
  }

  await send(s, stepWrite(1))
  await vi.advanceTimersByTimeAsync(PACE.eventMs)
  expect(seen).toEqual([1])
  await vi.advanceTimersByTimeAsync(PACE.eventMs)
  expect(seen).toEqual([1, 2])
})

test("month view says running while the step's events are still arriving", async () => {
  const s = server()
  s.reset(0, true)
  await send(s, stepWrite(1))

  const during = await (await s.fetch(`/api/months/${fixture.month}`)).json()
  expect(during.review.status).toBe('running')
  await vi.advanceTimersByTimeAsync(PACE.eventMs * fixture.steps[1].events.length)
  const after = await (await s.fetch(`/api/months/${fixture.month}`)).json()
  expect(after.review.status).toBe('waiting')
})

test('reset cancels pending events', async () => {
  const s = server()
  s.reset(0, true)
  await send(s, stepWrite(1))
  await vi.advanceTimersByTimeAsync(PACE.eventMs)

  s.reset(0, true)
  const source = new s.EventSource(`${review}/events`)
  const seen = vi.fn()
  source.addEventListener('agent.discovered', seen)
  await vi.advanceTimersByTimeAsync(PACE.eventMs * 20)

  expect(seen).not.toHaveBeenCalled()
  expect(s.arriving()).toBe(false)
})

test('a stream opened mid-run replays what was delivered', async () => {
  const s = server()
  s.reset(2, true)
  const source = new s.EventSource(`${review}/events`)
  const seen: number[] = []
  source.addEventListener('review.question', (event) => seen.push(Number(event.lastEventId)))
  await vi.advanceTimersByTimeAsync(0)

  const questions = fixture.steps
    .slice(0, 3)
    .flatMap((step) => step.events)
    .filter((event) => event.type === 'review.question')
    .map((event) => event.seq)
  expect(seen).toEqual(questions)
})

test('an unknown read throws', async () => {
  await expect(server().fetch('/api/reviews/other/events-log')).rejects.toThrow('no answer')
})

test('another month has no review', async () => {
  const view = await (await server().fetch('/api/months/2026-11')).json()
  expect(view).toMatchObject({ month: '2026-11', review: null })
})
