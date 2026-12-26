import { uiText as __uiText } from './i18n'

export interface UiLanguageInfo { code: string; name: string }
export type UiLanguage = string

export const SUPPORTED_LANGUAGES: readonly UiLanguageInfo[] = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
]

export const UI_LANGUAGE: UiLanguage = SUPPORTED_LANGUAGES.find(language => language.code === import.meta.env.VITE_FIGUI_LOCALE)?.code ?? 'en'
export const LANGUAGE_NAMES: Record<string, string> = Object.fromEntries(SUPPORTED_LANGUAGES.map(language => [language.code, language.name]))

/** Only allow known languages and release versions in download paths. */
export function firmwareUrl(version: string, language: UiLanguage): string {
  if (!/^\d+\.\d+\.\d+[a-z0-9_-]*$/i.test(version)) throw new Error(__uiText("lib.language.coverage.1", "Invalid release version"))
  if (!SUPPORTED_LANGUAGES.some(item => item.code === language)) throw new Error(__uiText("lib.language.unsupported.1", "Unsupported language"))
  const name = language === 'en' ? 'index.html.gz' : `index.${language}.html.gz`
  return `https://github.com{version}/${name}`
}