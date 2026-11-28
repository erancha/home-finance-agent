import { useTranslation } from 'react-i18next'
import type { Language } from '../../i18n/index.ts'
import { failureText } from '../../i18n/errorText.ts'
import { useReportInLanguage } from './useReportInLanguage.ts'

/** The review's report in the page's language; dimmed when the page shows charges the report
 * does not narrate. */
export function Report({
  reviewId,
  streamed,
  startLanguage,
  completed,
  outOfSync,
}: {
  reviewId: string
  streamed: string
  startLanguage: Language | null
  completed: boolean
  outOfSync: boolean
}) {
  const { t } = useTranslation()
  const { text, translating, error } = useReportInLanguage(
    reviewId,
    streamed,
    startLanguage,
    completed,
  )
  return (
    <section className={outOfSync ? 'out-of-sync' : undefined}>
      <h2>{t('report.title')}</h2>
      {translating && <p className="muted">{t('report.translating')}</p>}
      {error !== null && <p role="alert" className="error">{failureText(error)}</p>}
      {text !== null && (
        <pre className="report" dir="auto">
          {text}
        </pre>
      )}
    </section>
  )
}
