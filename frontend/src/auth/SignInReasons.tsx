import { type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { withBold } from '../components/withBold.tsx'
import { listOf } from '../i18n/index.ts'

// Google's help page "How Sign in with Google helps you share data safely". It carries no
// language parameter, so Google answers in the visitor's own language.
const GOOGLE_HELP_URL = 'https://support.google.com/accounts/answer/12921417'

// The reasons are `signIn.reasons` in the locale files; **marked** words show in bold. The first
// two answer the fear of handing the agent access to a Google account, since a worried reader
// discounts advantages until then; the last two argue the advantages.

/**
 * The toggle under the landing page's sign-in button and the text it opens in place: why signing
 * in with Google is safe for a visitor who does not know this site, ending with a link to
 * Google's own account of it. The sign-in button owns whether it is open, since it frames itself
 * while it is. A close button at the end of the toggle's line closes it too, and the link marks
 * that it opens a new tab, so it is not taken for the way out. While it is closed, the toggle's
 * line holds beside, what the landing page places there.
 */
export function SignInReasons({
  open,
  onOpenChange,
  beside,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  beside?: ReactNode
}) {
  const { t } = useTranslation()
  const toggle = useRef<HTMLButtonElement>(null)
  const text = useRef<HTMLDivElement>(null)
  // Opening scrolls down to the explanation's last line, which on a phone opens below the fold.
  useEffect(() => {
    if (open) text.current!.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [open])
  return (
    <>
      <div className="sign-in-why-row">
        <button
          ref={toggle}
          type="button"
          className="sign-in-why"
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
        >
          {t('signIn.why')}
        </button>
        {!open && beside}
        {open && (
          <button
            type="button"
            className="sign-in-why-close"
            aria-label={t('signIn.closeExplanation')}
            onClick={() => {
              onOpenChange(false)
              // The close button leaves with the text, so focus returns to what reopens it.
              toggle.current?.focus()
            }}
          >
            ✕
          </button>
        )}
      </div>
      {open && (
        <div ref={text} className="sign-in-why-text">
          <p>{withBold(t('signIn.reasonsLead'))}</p>
          <ul className="landing-details">
            {listOf('signIn.reasons').map((point) => (
              <li key={point}>{withBold(point)}</li>
            ))}
          </ul>
          <a
            href={GOOGLE_HELP_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={t('signIn.googleExplanationLabel')}
          >
            {t('signIn.googleExplanation')} <span aria-hidden="true">↗</span>
          </a>
        </div>
      )}
    </>
  )
}
