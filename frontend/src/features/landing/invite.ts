import { listOf } from '../../i18n/index.ts'

/** The wa.me composer with the invite filled in, leaving only the pick of a contact or group.
 * The message is in the page's language. An empty line separates the paragraphs. The page's own
 * address closes the message right under the line that leads into it, so the invite names
 * whichever deployment sent it. */
export function whatsAppInviteUrl(): string {
  const message = `${listOf('landing.inviteMessage').join('\n\n')}\n${window.location.origin}`
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}
