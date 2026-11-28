import { afterEach, describe, expect, it } from 'vitest'
import {
  formatAmount,
  formatDate,
  formatShekels,
  formatShekelsSum,
  formatTimestamp,
} from './format.ts'
import { i18n } from './i18n/index.ts'


afterEach(() => i18n.changeLanguage('he'))
// Hebrew text carries invisible direction marks around numbers; the visible text is compared.
const plain = (text: string) => text.replace(/[\u200e\u200f]/g, '')

describe('formatAmount', () => {
  it('rounds to whole units and separates thousands', () => {
    expect(plain(formatAmount('1248.82'))).toBe('1,249')
    expect(plain(formatAmount('120.49'))).toBe('120')
    expect(plain(formatAmount('-35.50'))).toBe('-36')
    expect(plain(formatAmount('1234567'))).toBe('1,234,567')
  })

  it('refuses text that is not a number', () => {
    expect(() => formatAmount('abc')).toThrow('not an amount: abc')
  })
})

describe('formatShekels', () => {
  it('shows a card-currency amount as whole shekels, the sign after the number in Hebrew', () => {
    expect(plain(formatShekels('1248.82'))).toBe('1,249\u00a0₪')
    expect(plain(formatShekels('-35.50'))).toBe('-36\u00a0₪')
  })

  it('puts the sign before the number in English', async () => {
    await i18n.changeLanguage('en')
    expect(formatShekels('1248.82')).toBe('₪1,249')
    expect(formatShekels('-35.50')).toBe('-₪36')
  })

  it('refuses text that is not a number', () => {
    expect(() => formatShekels('abc')).toThrow('not an amount: abc')
  })
})

describe('formatShekelsSum', () => {
  it('adds amounts up and shows the sum as whole shekels', async () => {
    expect(plain(formatShekelsSum(['1200.10', '130.20', '0.20']))).toBe('1,331\u00a0₪')
    expect(plain(formatShekelsSum([]))).toBe('0\u00a0₪')
    await i18n.changeLanguage('en')
    expect(formatShekelsSum(['1200.10', '130.20', '0.20'])).toBe('₪1,331')
  })

  it('refuses text that is not a number', () => {
    expect(() => formatShekelsSum(['1.00', 'abc'])).toThrow('not an amount: abc')
  })
})

describe('formatDate', () => {
  it('shows an ISO date with two-digit day and month, whatever the time zone', async () => {
    expect(formatDate('2026-01-02')).toBe('02.01.2026')
    expect(formatDate('2026-12-31')).toBe('31.12.2026')
    await i18n.changeLanguage('en')
    expect(formatDate('2026-01-02')).toBe('02/01/2026')
  })

  it('refuses text that is not an ISO date', () => {
    expect(() => formatDate('2026-1-2')).toThrow('not a date: 2026-1-2')
    expect(() => formatDate('02/01/2026')).toThrow('not a date: 02/01/2026')
  })
})

describe('formatTimestamp', () => {
  it('shows an ISO time as the local date and 24-hour time', async () => {
    const iso = new Date(2026, 0, 2, 3, 4, 5).toISOString()
    expect(formatTimestamp(iso)).toBe('02.01.2026, 03:04:05')
    await i18n.changeLanguage('en')
    expect(formatTimestamp(iso)).toBe('02/01/2026, 03:04:05')
  })

  it('refuses text that is not a time', () => {
    expect(() => formatTimestamp('soon')).toThrow('not a time: soon')
  })
})
