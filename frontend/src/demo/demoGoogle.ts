/**
 * Stands in for Google Identity Services on the demo page: the button it draws, when pressed,
 * hands the press to the player, which shows Google's plain card before the sign-in completes.
 * With no player listening (the visitor pressing it after the run) the sign-in completes at once.
 */
import type { GoogleCredential, GoogleIdentity } from '../auth/google.ts'
import { i18n } from '../i18n/index.ts'

export const DEMO_CREDENTIAL = 'demo-credential'

export class DemoGoogle implements GoogleIdentity {
  /** Receives each press; calling complete finishes the sign-in. */
  onPress: ((complete: () => void) => void) | null = null
  private callback: ((response: GoogleCredential) => void) | null = null

  initialize(config: { client_id: string; callback: (response: GoogleCredential) => void }) {
    this.callback = config.callback
  }

  renderButton(parent: HTMLElement) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'demo-google-button'
    button.textContent = this.buttonText()
    button.addEventListener('click', () => {
      const callback = this.callback
      if (callback === null) throw new Error('renderButton before initialize')
      const complete = () => callback({ credential: DEMO_CREDENTIAL })
      if (this.onPress === null) complete()
      else this.onPress(complete)
    })
    parent.replaceChildren(button)
  }

  buttonText(): string {
    return i18n.t('signIn.button')
  }

  install(): void {
    window.google = { accounts: { id: this } }
  }
}
