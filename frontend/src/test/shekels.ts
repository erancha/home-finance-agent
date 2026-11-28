import { formatShekels } from '../format.ts'

/** An amount as the page shows it, with the no-break space as a plain one, which is how
 * Testing Library's text matching sees the page. */
export function shekels(text: string): string {
  return formatShekels(text).replace(/ /g, ' ')
}
