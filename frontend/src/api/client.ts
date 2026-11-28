/** Fired on window when the server answers 401: the sign-in ended, whatever the page was doing. */
export const SIGNED_OUT_EVENT = 'hfm:signed-out'

/**
 * A failed API answer. The server's `detail` carries a stable `code` and the `params` that fill
 * its translated text; `message` is the English text for logs. FastAPI's own validation 422
 * (a list) has the frontend-only code `request-invalid`; an answer without a code, such as a
 * proxy's bare 500, leaves `code` undefined.
 */
export class ApiException extends Error {
  readonly status: number
  readonly code: string | undefined
  readonly params: Record<string, unknown>

  constructor(status: number, detail: unknown) {
    super(messageOf(status, detail))
    this.status = status
    this.code = codeOf(detail)
    this.params = paramsOf(detail)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function codeOf(detail: unknown): string | undefined {
  if (Array.isArray(detail)) return 'request-invalid'
  return isRecord(detail) && typeof detail.code === 'string' ? detail.code : undefined
}

function paramsOf(detail: unknown): Record<string, unknown> {
  if (!isRecord(detail) || typeof detail.code !== 'string') return {}
  if (!isRecord(detail.params)) throw new Error(`error ${detail.code} carries no params`)
  return detail.params
}

function messageOf(status: number, detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (isRecord(detail) && typeof detail.message === 'string') return detail.message
  return `request failed with status ${status}`
}

/** The request never got an answer: fetch itself rejected, as it does when the server cannot be
 * reached. The rejection is kept as the cause. */
export class NetworkError extends Error {
  constructor(path: string, cause: unknown) {
    super(`no answer from ${path}`, { cause })
  }
}

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, init)
  } catch (e) {
    throw new NetworkError(path, e)
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const detail =
      typeof body === 'object' && body !== null && 'detail' in body ? body.detail : response.statusText
    if (response.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
    throw new ApiException(response.status, detail)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}

export function apiGet<T>(path: string): Promise<T> {
  return send<T>(path)
}

export function apiDelete(path: string): Promise<void> {
  return send<void>(path, { method: 'DELETE' })
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return send<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
