import { getLanguage, t } from './i18n'
import type { ErrorType, RangeKey } from './types'

export const number = (value: number | null | undefined, maximumFractionDigits = 0) =>
  value == null ? '—' : new Intl.NumberFormat(getLanguage(), { maximumFractionDigits }).format(value)
export const dateTime = (value: string) => new Intl.DateTimeFormat(getLanguage(), {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(new Date(value))
export const shortDate = (value: string) => new Intl.DateTimeFormat(getLanguage(), { day: 'numeric', month: 'short' }).format(new Date(value))
export const rangeLabels: Record<RangeKey, string> = { day: '24 השעות האחרונות', week: '7 הימים האחרונים', month: '30 הימים האחרונים' }
export const errorLabels: Record<ErrorType, string> = { DNS: 'כתובת האתר לא נפתרה', TLS: 'שגיאה בתעודת האבטחה', CONNECTION: 'החיבור לא הצליח', TIMEOUT: 'תם זמן ההמתנה', INTERRUPTED: 'הבדיקה הופסקה' }
export function relativeTime(value: string) {
  const seconds = Math.min(0, Math.round((new Date(value).getTime() - Date.now()) / 1000))
  const formatter = new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'auto' })
  if (Math.abs(seconds) < 60) return t('לפני רגע')
  if (Math.abs(seconds) < 3600) return formatter.format(Math.round(seconds / 60), 'minute')
  if (Math.abs(seconds) < 86400) return formatter.format(Math.round(seconds / 3600), 'hour')
  return formatter.format(Math.round(seconds / 86400), 'day')
}
