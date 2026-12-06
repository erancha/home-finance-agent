/**
 * Translation set-up for the page: Hebrew by default, English on a switch under the page.
 *
 * Core responsibilities:
 * - Initializes i18next with the two locale files, in the stored language
 * - Keeps `<html lang dir>` in step with the language (Hebrew is right to left)
 * - `useLanguage` reads and changes the language; the choice is stored under `hfm.language`;
 *   `currentLanguage` reads it outside React, refusing a value that is neither language
 * - `categoryName` / `categoryDescription` read the shared `config/categories.json`, and
 *   `lineOf` / `categoriesOf` the group of categories the totals show as one line
 */
import i18n from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import categories from '../../../config/categories.json'
import en from './en.json'
import he from './he.json'

export type Language = 'he' | 'en'

export const STORAGE_KEY = 'hfm.language'

const DIRECTIONS: Record<Language, 'rtl' | 'ltr'> = { he: 'rtl', en: 'ltr' }

function isLanguage(value: string | null | undefined): value is Language {
  return value === 'he' || value === 'en'
}

function asLanguage(value: string | undefined): Language {
  if (!isLanguage(value)) throw new Error(`unsupported language: ${value}`)
  return value
}

/** The language the page is shown in. */
export function currentLanguage(): Language {
  return asLanguage(i18n.resolvedLanguage)
}

// Storage can be blocked (private mode, site settings); the page then starts in Hebrew.
function readStoredLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return isLanguage(stored) ? stored : 'he'
  } catch {
    return 'he'
  }
}

function storeLanguage(language: Language) {
  try {
    localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // The choice then lasts until the page reloads.
  }
}

function applyToDocument(language: Language) {
  document.documentElement.lang = language
  document.documentElement.dir = DIRECTIONS[language]
  document.title = i18n.t('app.title', { lng: language })
}

i18n.on('languageChanged', (language) => applyToDocument(asLanguage(language)))
void i18n.use(initReactI18next).init({
  resources: { he: { translation: he }, en: { translation: en } },
  lng: readStoredLanguage(),
  fallbackLng: 'he',
  supportedLngs: ['he', 'en'],
  interpolation: { escapeValue: false },
})

export { i18n }

export function useLanguage(): { language: Language; setLanguage: (language: Language) => void } {
  const { i18n: instance } = useTranslation()
  return {
    language: asLanguage(instance.resolvedLanguage),
    setLanguage: (language) => {
      storeLanguage(language)
      void instance.changeLanguage(language)
    },
  }
}

type CategoryTexts = { name: string; description: string }
/** A category, or a group of them that the totals count as one line, which lists its members. */
type CategoryEntry = Record<Language, CategoryTexts> & { members?: string[] }

function categoryEntry(key: string): CategoryEntry {
  const entry = (categories as Record<string, CategoryEntry>)[key]
  if (entry === undefined) throw new Error(`unknown category: ${key}`)
  return entry
}

function categoryTexts(key: string): CategoryTexts {
  return categoryEntry(key)[currentLanguage()]
}

/** The totals line a category is shown in: its group's key, or the category itself. */
export function lineOf(category: string): string {
  const groups = Object.entries(categories as Record<string, CategoryEntry>)
  const group = groups.find(([, entry]) => entry.members?.includes(category) === true)
  return group === undefined ? category : group[0]
}

/** The categories a totals line counts: a group's members, or the category itself. */
export function categoriesOf(line: string): string[] {
  return categoryEntry(line).members ?? [line]
}

export function categoryName(key: string): string {
  return categoryTexts(key).name
}

export function categoryDescription(key: string): string {
  return categoryTexts(key).description
}

/** A list in the locale files (the landing page's bullets, say) in the current language. Like
 * `categoryName`, it is not reactive: the caller re-renders through `useTranslation`. */
export function listOf<T = string>(key: string): T[] {
  const list: unknown = i18n.t(key, { returnObjects: true })
  if (!Array.isArray(list)) throw new Error(`not a list: ${key}`)
  return list as T[]
}
