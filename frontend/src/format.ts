import { currentLanguage, type Language } from './i18n/index.ts'

const LOCALES: Record<Language, string> = { he: 'he-IL', en: 'en-IL' }

const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()

// Formatters are costly to build and keyed by language, so a switch picks the other one.
function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat>(
  kind: string,
  build: (locale: string) => T,
): T {
  const locale = LOCALES[currentLanguage()]
  const key = `${kind}:${locale}`
  let formatter = formatters.get(key)
  if (formatter === undefined) {
    formatter = build(locale)
    formatters.set(key, formatter)
  }
  return formatter as T
}

const whole = () =>
  cached('whole', (locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }))

const wholeShekels = () =>
  cached(
    'shekels',
    (locale) =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'ILS',
        maximumFractionDigits: 0,
      }),
  )

// A date has no time zone, so it is formatted as UTC from a UTC date and never shifts.
const dateOnly = () =>
  cached(
    'date',
    (locale) =>
      new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
      }),
  )

const timestamp = () =>
  cached(
    'timestamp',
    (locale) =>
      new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
  )

function amountOf(text: string): number {
  const value = Number(text)
  if (Number.isNaN(value)) throw new Error(`not an amount: ${text}`)
  return value
}

/** An amount as whole units with thousands separators; the server keeps the exact value. */
export function formatAmount(text: string): string {
  return whole().format(amountOf(text))
}

/** An amount in the card currency, shekels, as whole units with the shekel sign. */
export function formatShekels(text: string): string {
  return wholeShekels().format(amountOf(text))
}

/** The sum of amounts as whole shekels; the float error of adding two-decimal amounts is far
 * below the rounding to whole units. */
export function formatShekelsSum(texts: string[]): string {
  return wholeShekels().format(texts.reduce((sum, text) => sum + amountOf(text), 0))
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** An ISO date as day, month and year in the page language's own notation. The text is split,
 * not parsed as a local time, so the day never shifts with the browser's time zone. */
export function formatDate(iso: string): string {
  const match = ISO_DATE.exec(iso)
  if (match === null) throw new Error(`not a date: ${iso}`)
  const [, year, month, day] = match
  return dateOnly().format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))))
}

/** An ISO time as the date and the 24-hour time of the browser's time zone. */
export function formatTimestamp(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) throw new Error(`not a time: ${iso}`)
  return timestamp().format(t)
}
