import { useEffect, useRef, useState } from 'react'
import { fetchReport } from '../../api/reviews.ts'
import { asError } from '../../i18n/errorText.ts'
import { useLanguage, type Language } from '../../i18n/index.ts'

/** What the server answered for one report in one language. */
type Answer = { text: string } | { error: Error }

/**
 * A review's report in the page's current language.
 *
 * The page shows a report only while its review is finished, the one state in which the server
 * translates it. The streamed report is shown as it is while the page is in the review's start
 * language; in the other language the server is asked. Each answer is kept per report and
 * language, so a switch back asks nothing, and an answer is only ever shown in the language it was
 * asked in. A reloaded page does not know the start language (null), so it asks for the current
 * language as well.
 *
 * The streamed text is part of a report's key: a recategorize rewrites the report under the
 * same review id, and the rewritten report needs its own translation.
 */
export function useReportInLanguage(
  reviewId: string,
  streamed: string,
  startLanguage: Language | null,
): { text: string | null; translating: boolean; error: Error | null } {
  const { language } = useLanguage()
  // Key: a report's key and a language, as built by answerKey.
  // Value: the server's answer for that report in that language.
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(new Map())
  // The answer keys asked for, answered or in flight, so no pair is asked for twice.
  const asked = useRef(new Set<string>())

  const key = answerKey(reviewId, streamed, language)
  const streamedFits = language === startLanguage
  const answer = streamedFits ? undefined : answers.get(key)

  useEffect(() => {
    if (streamedFits || asked.current.has(key)) return
    asked.current.add(key)
    const keep = (value: Answer) => setAnswers((known) => new Map(known).set(key, value))
    fetchReport(reviewId, language).then(
      (text) => keep({ text }),
      (e: unknown) => keep({ error: asError(e) }),
    )
  }, [streamedFits, key, reviewId, language])

  if (streamedFits) return { text: streamed, translating: false, error: null }
  if (answer === undefined) return { text: null, translating: true, error: null }
  if ('error' in answer) return { text: null, translating: false, error: answer.error }
  return { text: answer.text, translating: false, error: null }
}

function answerKey(reviewId: string, streamed: string, language: Language): string {
  return JSON.stringify([reviewId, streamed, language])
}
