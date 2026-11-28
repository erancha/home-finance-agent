import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchReport, startReview } from './reviews.ts'

function respond(body: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

function sentBody(fetch: ReturnType<typeof respond>): unknown {
  const [, init] = fetch.mock.calls[0] as [string, RequestInit]
  return JSON.parse(init.body as string)
}

afterEach(() => vi.unstubAllGlobals())

describe('reviews api', () => {
  it('start sends language', async () => {
    const fetch = respond({ id: 'r1' })
    await startReview('2026-09', 'he')
    expect(fetch.mock.calls[0][0]).toBe('/api/reviews')
    expect(sentBody(fetch)).toEqual({ month: '2026-09', language: 'he' })
  })

  it('asks for the report in a language and answers its text', async () => {
    const fetch = respond({ text: 'The month in review' })
    await expect(fetchReport('r1', 'en')).resolves.toBe('The month in review')
    expect(fetch.mock.calls[0][0]).toBe('/api/reviews/r1/report')
    expect(sentBody(fetch)).toEqual({ language: 'en' })
  })
})
