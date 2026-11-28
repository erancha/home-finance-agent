import { useTranslation } from 'react-i18next'
import { SessionHeader } from './auth/SessionHeader.tsx'
import { useSession } from './auth/useSession.ts'
import { failureText } from './i18n/errorText.ts'
import { LanguageSwitcher } from './i18n/LanguageSwitcher.tsx'
import { Landing } from './features/landing/Landing.tsx'
import { ReviewPage } from './features/review/ReviewPage.tsx'

/** The review page is reached only signed in; the month stays in the URL across a sign-in. */
export function App() {
  const { t } = useTranslation()
  const { session, signedIn, signOut } = useSession()
  switch (session.state) {
    case 'loading':
      return (
        <main>
          <p className="muted">{t('app.checkingSession')}</p>
        </main>
      )
    case 'failed':
      return (
        <main>
          <p role="alert" className="error">
            {t('app.sessionCheckFailed', { message: failureText(session.error) })}
          </p>
        </main>
      )
    case 'signed-out':
      return <Landing onSignedIn={signedIn} />
    case 'signed-in':
      return (
        <>
          <SessionHeader user={session.user} onSignOut={() => void signOut()} />
          <ReviewPage />
          <div className="page-language">
            <LanguageSwitcher />
          </div>
        </>
      )
  }
}
