import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { User } from '../../api/types.ts'
import { SignInButton } from '../../auth/SignInButton.tsx'
import { withBold } from '../../components/withBold.tsx'
import { LanguageSwitcher } from '../../i18n/LanguageSwitcher.tsx'
import { listOf } from '../../i18n/index.ts'
import { demoFlashClass } from './demoFlash.ts'
import { whatsAppInviteUrl } from './invite.ts'

export const SOURCE_URL = 'https://github.com/erancha/home-finance-agent'
// The playable demo, published to GitHub Pages by .github/workflows/pages.yml.
const DEMO_URL = 'https://erancha.github.io/home-finance-agent/demo.html'
/** How long the demo plays at the speed it starts at, to the nearest five seconds, shown in its
 * link so a visitor knows what a click costs; a test holds it to the recording. */
export const DEMO_SECONDS = 55
/** The mark after the demo's length, which the second line of the link's hint explains. */
export const DEMO_LENGTH_MARK = '*'
/** The marks before the demo and invite links, the same as the invite message's own. */
const DEMO_MARK = '▶️'
const INVITE_MARK = '💬'

interface Step {
  title: string
  text: string
}

/**
 * The signed-out page: one card in the middle of the page, under the tab's icon, the product name
 * and the tagline, that pitches the agent over the sign-in button, with a toggle that adds the
 * details. Links under the card open the playable demo, invite a friend or open the source;
 * the language switch sits under them. Its markup is loan-analyzer's, which the shared
 * landing.css styles.
 */
export function Landing({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  // Opening the sign-in explanation folds the details back, so one subject is open at a time.
  const foldOnExplain = (event: { target: EventTarget }) => {
    const toggle = (event.target as Element).closest('.sign-in-why')
    if (toggle?.getAttribute('aria-expanded') === 'false') setExpanded(false)
  }
  return (
    <main className="landing">
      <div className="landing-card" onClick={foldOnExplain}>
        <h1 className="app-heading">
          {/* The same file as the tab's icon, so the two cannot drift apart; decorative. */}
          <img className="app-icon" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" /> {t('app.title')}
        </h1>
        {/* A sibling of the heading, so the heading's accessible name stays the bare title. */}
        <p className="app-tagline landing-flash">{t('landing.tagline')}</p>
        {listOf('landing.lead').map((line) => (
          <p key={line} className="landing-pitch">
            {withBold(line)}
          </p>
        ))}
        <ol className="landing-steps">
          {listOf<Step>('landing.steps').map((step) => (
            <li key={step.title}>
              <span>
                <strong>{step.title}</strong>: {step.text}
              </span>
            </li>
          ))}
        </ol>
        {expanded && (
          <ul className="landing-details">
            {listOf('landing.details').map((detail) => (
              <li key={detail}>{withBold(detail)}</li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="landing-more landing-flash"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t('landing.less') : t('landing.more')}
        </button>
        <SignInButton onSignedIn={onSignedIn} />
      </div>
      <footer className="landing-links">
        <a
          href={DEMO_URL}
          className={`landing-flash ${demoFlashClass() ?? ''}`}
          target="_blank"
          rel="noreferrer"
          title={t('landing.demoHint', { mark: DEMO_LENGTH_MARK })}
        >
          <span className="link-mark" aria-hidden="true">
            {DEMO_MARK}
          </span>
          {t('landing.demoLink', { seconds: DEMO_SECONDS })}
          <sup>{DEMO_LENGTH_MARK}</sup>
          {t('landing.demoLinkAfter')}
        </a>
        <a href={whatsAppInviteUrl()} target="_blank" rel="noreferrer">
          <span className="link-mark" aria-hidden="true">
            {INVITE_MARK}
          </span>
          {t('landing.inviteLink')}
        </a>
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          {t('landing.sourceLink')}
        </a>
      </footer>
      <div className="page-language">
        <LanguageSwitcher />
      </div>
    </main>
  )
}
