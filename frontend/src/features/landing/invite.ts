import { t } from 'i18next'
import { listOf } from '../../i18n/index.ts'

/** The wa.me composer with the invite filled in, leaving only the pick of a contact or group.
 * The message is in the page's language. An empty line separates the paragraphs. After the
 * pitch, the page's own address and the demo's each sit right under the line that leads into
 * them, in a paragraph of their own, so a reader who wants the demo taps straight into it. The
 * page's address names whichever deployment sent the invite. */
export function whatsAppInviteUrl(demoUrl: string): string {
  const message = [
    ...listOf('landing.inviteMessage'),
    `${t('landing.inviteSite')}\n${window.location.origin}`,
    `${t('landing.inviteDemo')}\n${demoUrl}`,
  ].join('\n\n')
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}
