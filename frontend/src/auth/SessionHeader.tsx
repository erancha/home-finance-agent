import { useTranslation } from 'react-i18next'
import type { User } from '../api/types.ts'

interface Props {
  user: User
  onSignOut: () => void
}

/** Google sends email and name only for the scopes the button asks; the id is always there. */
export function displayName(user: User): string {
  return user.email ?? user.name ?? user.id
}

export function SessionHeader({ user, onSignOut }: Props) {
  const { t } = useTranslation()
  return (
    <header className="session-bar">
      <span>{t('session.signedInAs', { name: displayName(user) })}</span>
      <button type="button" className="secondary" onClick={onSignOut}>
        {t('session.signOut')}
      </button>
    </header>
  )
}
