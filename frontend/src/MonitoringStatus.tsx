import { useResource } from './api'
import { t } from './i18n'

export function MonitoringStatus() {
  const { data, error } = useResource<{ enabled: boolean }>('/api/monitoring')
  if (!data && !error) return null
  return <p className="data-timestamp" role="status">{t(error
    ? 'לא ניתן לברר כרגע אם הניטור האוטומטי מופעל.'
    : data?.enabled
      ? 'ניטור אוטומטי פעיל: בדיקת זמינות בערך כל 5 דקות לאתרים פעילים, כשהשרת פועל. מתחיל 5 דקות לאחר הפעלת השרת. סריקות מפורטות מופעלות ידנית.'
      : 'הניטור האוטומטי כבוי בהגדרות השרת. בדיקות ידניות זמינות.')}</p>
}
