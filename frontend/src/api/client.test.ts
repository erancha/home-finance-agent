import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiException,
  NetworkError,
  SIGNED_OUT_EVENT,
  apiDelete,
  apiGet,
  apiPost,
} from './client.ts'

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(body === undefined ? null : JSON.stringify(body), { status }),
    ),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('client', () => {
  it('turns an error body into an ApiException carrying status, code and params', async () => {
    const detail = { code: 'month-reviewed', params: { month: '2026-09' }, message: 'cleared' }
    respond(409, { detail })
    const error = await apiPost('/x', {}).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiException)
    expect(error).toMatchObject({
      status: 409, code: 'month-reviewed', params: { month: '2026-09' }, message: 'cleared',
    })
  })

  it('maps request validation messages to the request-invalid code', async () => {
    respond(422, { detail: [{ loc: ['body', 'month'], msg: 'String should match pattern' }] })
    await expect(apiPost('/x', {})).rejects.toMatchObject({ status: 422, code: 'request-invalid' })
  })

  it('leaves the code undefined for an answer without one', async () => {
    respond(500, { detail: 'Internal Server Error' })
    await expect(apiGet('/x')).rejects.toMatchObject({ code: undefined, params: {} })
  })

  it('refuses a coded detail without params', async () => {
    respond(409, { detail: { code: 'review-busy', message: 'busy' } })
    await expect(apiGet('/x')).rejects.toThrow('error review-busy carries no params')
  })

  it('uses a string detail as the message', async () => {
    respond(409, { detail: 'review is running' })
    await expect(apiGet('/x')).rejects.toThrow('review is running')
  })

  it('turns a fetch that never answers into a NetworkError', async () => {
    const refused = new TypeError('Failed to fetch')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(refused))
    const error = await apiGet('/x').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NetworkError)
    expect(error).toMatchObject({ cause: refused })
  })

  it('sends DELETE', async () => {
    respond(204, undefined)
    await expect(apiDelete('/x')).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledWith('/x', expect.objectContaining({ method: 'DELETE' }))
  })

  it('returns undefined for 204', async () => {
    respond(204, undefined)
    await expect(apiPost('/x', {})).resolves.toBeUndefined()
  })

  it('announces a 401 on window so the page can drop to sign-in', async () => {
    const heard = vi.fn()
    window.addEventListener(SIGNED_OUT_EVENT, heard)
    respond(401, { detail: 'sign in to continue' })
    await expect(apiGet('/x')).rejects.toThrow('sign in to continue')
    expect(heard).toHaveBeenCalledOnce()
    respond(404, { detail: 'nope' })
    await expect(apiGet('/x')).rejects.toThrow('nope')
    expect(heard).toHaveBeenCalledOnce()
    window.removeEventListener(SIGNED_OUT_EVENT, heard)
  })

  it('posts the body as JSON', async () => {
    respond(202, { id: 'r1' })
    await apiPost('/x', { a: 1 })
    expect(fetch).toHaveBeenCalledWith('/x', expect.objectContaining({ method: 'POST', body: '{"a":1}' }))
  })
})
