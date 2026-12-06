import type { Language } from '../i18n/index.ts'
import { apiDelete, apiGet, apiPost } from './client.ts'
import type { Answers, ExpectedData, MerchantCategories, MonthView } from './types.ts'

/** The review's report is written in the language it starts in. */
export function startReview(month: string, language: Language): Promise<{ id: string }> {
  return apiPost('/api/reviews', { month, language })
}

/** A completed review's report in the language; the server translates it once per language. */
export async function fetchReport(id: string, language: Language): Promise<string> {
  const { text } = await apiPost<{ text: string }>(`/api/reviews/${id}/report`, { language })
  return text
}

export function clearReview(id: string): Promise<void> {
  return apiDelete(`/api/reviews/${id}`)
}

export function getMonth(month: string): Promise<MonthView> {
  return apiGet(`/api/months/${month}`)
}

export function getExpected(id: string): Promise<ExpectedData> {
  return apiGet(`/api/reviews/${id}/expected`)
}

export function answerReview(id: string, answers: Answers): Promise<void> {
  return apiPost(`/api/reviews/${id}/answers`, { answers })
}

/** Fetches an intermediate review's skipped cards again; the server answers before the run. */
export function rescanReview(id: string): Promise<void> {
  return apiPost(`/api/reviews/${id}/rescan`, {})
}

export function recategorizeReview(id: string, categories: MerchantCategories): Promise<void> {
  return apiPost(`/api/reviews/${id}/categories`, { categories })
}
