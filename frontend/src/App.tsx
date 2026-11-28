import { useTranslation } from 'react-i18next'
import { displayName } from './auth/displayName.ts'
import { useSession } from './auth/useSession.ts'
import { AppHeader } from './components/AppHeader.tsx'
import { failureText } from './i18n/errorText.ts'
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
          <AppHeader
            appName={t('app.title')}
            person={{ name: displayName(session.user), email: session.user.email }}
            onSignOut={() => void signOut()}
          />
          <ReviewPage />
        </>
      )
  }
}
