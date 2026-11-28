import { useSyncExternalStore } from 'react'
import { translations } from './translations'

export type Language = 'he' | 'ar' | 'en' | 'ru'
export const languages: readonly { code: Language; name: string }[] = [{ code: 'he', name: 'עברית' }, { code: 'ar', name: 'العربية' }, { code: 'en', name: 'English' }, { code: 'ru', name: 'Русский' }]
const valid = (value: string | null): value is Language => languages.some(item => item.code === value)
let current: Language = 'he'
try { const stored = localStorage.getItem('ramio.language'); if (valid(stored)) current = stored } catch { /* Storage can be unavailable in a private or restricted browser. */ }
const listeners = new Set<() => void>()
export const getLanguage = () => current
const apply = () => { document.documentElement.lang = current; document.documentElement.dir = current === 'he' || current === 'ar' ? 'rtl' : 'ltr' }
apply()
export function setLanguage(language: Language) {
  if (!valid(language) || language === current) return
  current = language
  try { localStorage.setItem('ramio.language', language) } catch { /* Session preference still works. */ }
  apply()
  listeners.forEach(listener => listener())
}
window.addEventListener('storage', event => { if (event.key === 'ramio.language') { const next = valid(event.newValue) ? event.newValue : 'he'; if (next !== current) { current = next; apply(); listeners.forEach(listener => listener()) } } })
export function useLanguage() { return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, getLanguage) }
export function t(key: string, ...values: (string | number)[]): string {
  const index = current === 'en' ? 0 : current === 'ar' ? 1 : 2
  const text = current === 'he' ? key : translations[key]?.[index] ?? key
  return text.replace(/\{(\d+)\}/g, (token, digit: string) => values[Number(digit)] === undefined ? token : String(values[Number(digit)]))
}
