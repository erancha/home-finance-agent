import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { getAuthConfig, signIn } from '../api/auth.ts'
import type { User } from '../api/types.ts'
import { failureText } from '../i18n/errorText.ts'
import { loadGoogleIdentity } from './google.ts'

interface Props {
  onSignedIn: (user: User) => void
  /** The button's wording, as Google's options name it. */
  text?: 'signin_with' | 'continue_with'
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Renders Google's own button into slot once the client id and the Google script are in; the
 * credential it produces is posted to the server, which answers with the session cookie. Returns
 * why that failed, if it did.
 */
export function useGoogleButton(
  slot: RefObject<HTMLDivElement | null>,
  onSignedIn: (user: User) => void,
  text: NonNullable<Props['text']> = 'signin_with',
): Error | null {
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    let current = true
    Promise.all([getAuthConfig(), loadGoogleIdentity()]).then(
      ([config, google]) => {
        if (!current || slot.current === null) return
        google.initialize({
          client_id: config.clientId,
          callback: ({ credential }) =>
            signIn(credential).then(
              (user) => current && onSignedIn(user),
              (e: unknown) => current && setError(asError(e)),
            ),
        })
        google.renderButton(slot.current, { theme: 'outline', size: 'large', text })
      },
      (e: unknown) => current && setError(asError(e)),
    )
    return () => {
      current = false
    }
  }, [slot, onSignedIn, text])

  return error
}

/** Google's own button where it stands alone, with the reason a sign-in failed under it. */
export function GoogleSignIn({ onSignedIn, text }: Props) {
  const slot = useRef<HTMLDivElement>(null)
  const error = useGoogleButton(slot, onSignedIn, text)

  return (
    <div className="sign-in">
      <div ref={slot} />
      {error !== null && <p role="alert" className="error">{failureText(error)}</p>}
    </div>
  )
}
