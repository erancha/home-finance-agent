/**
 * The page's wording of a server error: its stable code picks `errors.<code>` in the current
 * language and its params fill the text.
 *
 * Core responsibilities:
 * - `errorText` words a code and its params; a code without a translation reads as `errors.unknown`
 * - `failureText` words a caught error: an `ApiException` by its code, a `NetworkError` as
 *   `errors.network`, anything else as `errors.unknown` after logging it for the console
 * - `asError` keeps whatever a promise rejected with as an error, for `failureText` to word
 */
import { ApiException, NetworkError } from '../api/client.ts'
import { formatTimestamp } from '../format.ts'
import { i18n } from './index.ts'

const UNKNOWN = 'errors.unknown'

/** The ids of the refused answers, in words; the server's English reasons are for logs only. */
function rejectedAnswers(params: Record<string, unknown>): string {
  const { missing, unknown, invalid } = params as {
    missing: string[]
    unknown: string[]
    invalid: Record<string, string>
  }
  return [
    missing.length > 0 && i18n.t('errorParts.missing', { ids: missing.join(', ') }),
    unknown.length > 0 && i18n.t('errorParts.unknown', { ids: unknown.join(', ') }),
    Object.keys(invalid).length > 0 &&
      i18n.t('errorParts.invalid', { ids: Object.keys(invalid).join(', ') }),
  ]
    .filter((part) => part !== false)
    .join('; ')
}

export function errorText(code: string | undefined, params: Record<string, unknown>): string {
  const key = `errors.${code}`
  if (code === undefined || !i18n.exists(key)) return i18n.t(UNKNOWN)
  const values: Record<string, unknown> = { ...params }
  if (typeof params.nextStart === 'string') values.nextStart = formatTimestamp(params.nextStart)
  if (code === 'invalid-answers') values.details = rejectedAnswers(params)
  return i18n.t(key, values)
}

export function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e))
}

export function failureText(error: Error): string {
  if (error instanceof ApiException) return errorText(error.code, error.params)
  if (error instanceof NetworkError) return i18n.t('errors.network')
  console.error('unexpected failure', error)
  return i18n.t(UNKNOWN)
}
