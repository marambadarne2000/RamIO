import { useRef, useState } from 'react'
import { Activity } from 'lucide-react'
import { ApiError, mutateWebsite } from './api'
import { Button } from './components'
import { t } from './i18n'

export function ManualCheckButton({ id, onComplete }: { id: number; onComplete: () => void }) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function check() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await mutateWebsite(`/api/websites/${id}/checks`, 'POST')
      onComplete()
    } catch (failure) {
      setError(failure instanceof ApiError && failure.code === 'WEBSITE_CHANGED' ? 'האתר השתנה בזמן הבדיקה. רענני את הנתונים והפעילי בדיקה מחדש.' : failure instanceof ApiError && failure.status === 404 ? 'האתר הוסר מהמערכת. חזרי לרשימת האתרים ורענני אותה.' : failure instanceof ApiError && failure.status === 400 ? 'הכתובת חסומה: מותר לבדוק דומיינים ציבוריים בלבד, ללא כתובות פנימיות או מקומיות.' : failure instanceof ApiError && failure.status === 503 ? 'שירות הבדיקות עמוס או אינו זמין כרגע. נסי שוב בעוד רגע.' : 'לא התקבל אישור לבדיקה. רענני את הנתונים לפני ניסיון נוסף; ייתכן שהתוצאה נשמרה.')
    } finally { pending.current = false; setBusy(false) }
  }
  return <div className="manual-check"><Button type="button" onClick={() => { void check() }} disabled={busy}><Activity size={15} className={busy ? 'spin' : ''} aria-hidden="true" />{busy ? t('בודקת…') : t('בדיקה עכשיו')}</Button>{error && <p className="inline-check-error" role="alert">{t(error)}</p>}</div>
}
