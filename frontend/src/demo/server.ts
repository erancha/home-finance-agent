/**
 * The stand-in server: answers the app's requests in the page from the recorded run, so the real
 * app runs with no backend.
 *
 * - The run is a fixed sequence of writes. A write equal to the next one of the run (same path,
 *   same body, key order aside) advances the cursor and returns what the backend answered; the
 *   events it appended then arrive one at a time on the demo clock, as the backend's work did.
 * - Reads answer with the recording at the cursor. While a write's events are still arriving,
 *   the month view says the review runs, as the backend's would.
 * - A write the run does not hold answers 409 and fires UNAVAILABLE_EVENT, which the page words
 *   as "not available in the demo". A read with no route throws, so the replay test fails.
 * - reset puts the run at a step, with every event up to it delivered, and cancels deliveries
 *   in flight, which serves restart and the jump to an act.
 *
 * Building blocks: createDemoServer (fetch, EventSource, reset, subscribe), announceUnavailable.
 */
import type { MonthView, SequencedEvent } from '../api/types.ts'
import { DemoCancelled, type DemoClock } from './clock.ts'
import type { Fixture } from './fixture.ts'
import type { Pace } from './pace.ts'

export const UNAVAILABLE_EVENT = 'hfm-demo:unavailable'

export function announceUnavailable(): void {
  window.dispatchEvent(new Event(UNAVAILABLE_EVENT))
}

type Listener = (event: MessageEvent<string>) => void

/** Equal as JSON values, whatever the order of an object's keys. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  return (
    keysA.length === keysB.length &&
    keysA.every((key) =>
      sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  )
}

function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const refused = () => {
  announceUnavailable()
  return json(409, { detail: { message: 'not available in the demo' } })
}

export function createDemoServer(fixture: Fixture, clock: DemoClock, pace: Pace) {
  const { steps } = fixture
  let signedIn = false
  // The step whose write was accepted last; 0 is the page before the start.
  let cursor = 0
  let delivered: SequencedEvent[] = []
  // Bumped by reset, so a delivery in flight knows it was abandoned.
  let generation = 0
  let arriving = false
  const streams = new Set<DemoEventSource>()
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  class DemoEventSource {
    readonly url: string
    readonly listeners = new Map<string, Listener[]>()
    onopen: (() => void) | null = null
    onerror: (() => void) | null = null
    readyState = 0

    constructor(url: string | URL) {
      this.url = String(url)
      if (!this.url.endsWith(`/api/reviews/${fixture.reviewId}/events`)) {
        throw new Error(`The demo has no event stream at ${this.url}`)
      }
      streams.add(this)
      // As a browser does, the frames the server already holds arrive after the caller returns.
      const replay = [...delivered]
      setTimeout(() => {
        if (!streams.has(this)) return
        this.readyState = 1
        this.onopen?.()
        for (const event of replay) this.frame(event)
      }, 0)
    }

    addEventListener(type: string, listener: Listener) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
    }

    removeEventListener(type: string, listener: Listener) {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((l) => l !== listener))
    }

    frame(event: SequencedEvent) {
      const message = new MessageEvent(event.type, {
        data: JSON.stringify(event.data),
        lastEventId: String(event.seq),
      })
      for (const listener of this.listeners.get(event.type) ?? []) listener(message)
    }

    close() {
      this.readyState = 2
      streams.delete(this)
    }
  }

  async function deliver(events: SequencedEvent[], mine: number) {
    arriving = true
    notify()
    try {
      for (const event of events) {
        await clock.wait(pace.eventMs)
        if (mine !== generation) return
        delivered = [...delivered, event]
        for (const stream of streams) stream.frame(event)
        notify()
      }
    } catch (error) {
      if (!(error instanceof DemoCancelled)) throw error
    } finally {
      if (mine === generation) {
        arriving = false
        notify()
      }
    }
  }

  function monthView(month: string): MonthView {
    if (month !== fixture.month) return { ...steps[0].month, month, review: null }
    const view = steps[cursor].month
    return view.review !== null && arriving
      ? { ...view, review: { ...view.review, status: 'running' } }
      : view
  }

  function write(path: string, body: unknown): Response {
    const next = steps[cursor + 1]
    if (next?.write == null || next.write.path !== path || !sameJson(next.write.body, body)) {
      return refused()
    }
    cursor += 1
    void deliver(next.events, generation)
    notify()
    return json(next.write.status, next.write.response)
  }

  function answer(method: string, path: string, body: unknown): Response {
    const review = `/api/reviews/${fixture.reviewId}`
    if (method === 'GET' && path === '/api/auth/config') return json(200, fixture.authConfig)
    if (method === 'GET' && path === '/api/auth/me') {
      return signedIn
        ? json(200, fixture.user)
        : json(401, { detail: { code: 'not-signed-in', params: {}, message: 'not signed in' } })
    }
    if (method === 'POST' && path === '/api/auth/session') {
      signedIn = true
      notify()
      return json(200, fixture.user)
    }
    if (method === 'DELETE' && path === '/api/auth/session') {
      signedIn = false
      notify()
      return json(204, null)
    }
    if (method === 'GET' && path === '/api/agents') return json(200, { agents: fixture.agents })
    const month = /^\/api\/months\/(.+)$/.exec(path)
    if (method === 'GET' && month !== null) return json(200, monthView(month[1]))
    if (method === 'GET' && path === `${review}/expected`) {
      const expected = steps[cursor].expected
      if (expected === null) throw new Error('The page asked for expected charges mid-review')
      return json(200, expected)
    }
    if (method === 'POST' || method === 'DELETE') return write(path, body)
    throw new Error(`The demo has no answer for ${method} ${path}`)
  }

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
    return answer(method, url.pathname, body)
  }

  return {
    fetch,
    EventSource: DemoEventSource as unknown as typeof EventSource,
    /** Puts the run at the step, every event up to it delivered, the person signed in or out. */
    reset(step: number, signedInAtStep: boolean) {
      generation += 1
      arriving = false
      cursor = step
      signedIn = signedInAtStep
      delivered = steps.slice(0, step + 1).flatMap((s) => s.events)
      for (const stream of [...streams]) stream.close()
      notify()
    },
    cursor: () => cursor,
    signedIn: () => signedIn,
    arriving: () => arriving,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type DemoServer = ReturnType<typeof createDemoServer>
