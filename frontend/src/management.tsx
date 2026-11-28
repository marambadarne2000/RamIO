import { t } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Pencil, Play, Pause, Trash2, X } from 'lucide-react'
import { ApiError, mutateWebsite } from './api'
import { Button } from './components'
import type { Website } from './types'

export type ManagementAction = { kind: 'create' } | { kind: 'edit' | 'delete' | 'pause'; site: Website }

// Mirror the server's conservative ASCII normalization without changing path/query semantics.
function comparableUrl(value: string): string {
  const raw = value.trim()
  const parts = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?$/i.exec(raw)
  if (!parts) return raw
  const scheme = parts[1].toLowerCase()
  const authority = parts[2].toLowerCase().replace(scheme === 'https' ? /:443$/ : /:80$/, '')
  return `${scheme}://${authority}${parts[3] || '/'}${parts[4] ?? ''}`
}

export function WebsiteActions({ site, onAction }: { site: Website; onAction: (action: ManagementAction) => void }) {
  return <div className="row-actions"><Button onClick={() => onAction({ kind: 'edit', site })} aria-label={t("עריכת {0}", site.name)}><Pencil size={14} /><span>{t("עריכה")}</span></Button><Button onClick={() => onAction({ kind: 'pause', site })} aria-label={t("שינוי מצב ניטור של {0}", site.name)}>{site.paused ? <Play size={14} /> : <Pause size={14} />}<span>{site.paused ? t("חידוש") : t("השהיה")}</span></Button><Button className="danger-text" onClick={() => onAction({ kind: 'delete', site })} aria-label={t("מחיקת {0}", site.name)}><Trash2 size={14} /><span>{t("מחיקה")}</span></Button></div>
}

function mutationMessage(error: unknown) {
  if (!(error instanceof ApiError)) return "הפעולה לא הושלמה. רענני את הרשימה לפני ניסיון נוסף."
  switch (error.code) {
    case 'DUPLICATE_URL': return "הכתובת כבר קיימת במערכת. בחרי כתובת אחרת."
    case 'WEBSITE_LIMIT': return "אפשר לשמור עד 10 אתרים, כולל אתרים מושהים."
    case 'HISTORY_RESET_REQUIRED': return "שינוי הכתובת מחייב אישור למחיקת ההיסטוריה."
    case 'WEBSITE_NOT_FOUND': return "האתר כבר אינו קיים. סגרי את החלונית ורענני את הרשימה."
    case 'INVALID_WEBSITE_REQUEST': return "השם או הכתובת אינם תקינים. נדרשת כתובת HTTP/S של דומיין ציבורי בפורט רגיל."
    default: return error.status === 0 ? "לא התקבל אישור מהשרת. ייתכן שהשינוי נשמר; סגרי ורענני את הרשימה לפני ניסיון נוסף." : error.message
  }
}

export function ManagementDialog({ action, close, saved }: { action: ManagementAction; close: () => void; saved: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(action.kind === 'create' ? '' : action.site.name)
  const [url, setUrl] = useState(action.kind === 'create' ? 'https://' : action.site.url)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const errorRef = useRef<HTMLParagraphElement>(null)
  const isForm = action.kind === 'create' || action.kind === 'edit'
  const changedUrl = action.kind === 'edit' && comparableUrl(url) !== comparableUrl(action.site.url)
  const title = action.kind === 'create' ? t("הוספת אתר") : action.kind === 'edit' ? t("עריכת אתר") : action.kind === 'delete' ? t("מחיקת אתר") : action.site.paused ? t("חידוש ניטור") : t("השהיית ניטור")
  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close() }, [])
  useEffect(() => { if (error) errorRef.current?.focus() }, [error])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (isForm) {
      if (!name.trim() || name.length > 120 || /[\u0000-\u001f\u007f-\u009f]/.test(name)) { setError("יש להזין שם באורך 1–120 תווים ללא תווי בקרה."); return }
      try {
        const target = new URL(url.trim())
        if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || url.trim().length > 2048 || target.hash) throw new Error()
      } catch { setError("יש להזין כתובת HTTP או HTTPS מלאה, ללא פרטי כניסה או מקטע #."); return }
      if (changedUrl && !confirmed) { setError("יש לאשר ששינוי הכתובת מוחק את כל היסטוריית האתר."); return }
    }
    if (action.kind === 'delete' && !confirmed) { setError("יש לאשר את מחיקת האתר וההיסטוריה."); return }
    setBusy(true)
    try {
      if (action.kind === 'create') await mutateWebsite('/api/websites', 'POST', { name: name.trim(), url: url.trim() })
      else if (action.kind === 'edit') await mutateWebsite(`/api/websites/${action.site.id}`, 'PATCH', { name: name.trim(), url: url.trim(), confirmHistoryReset: changedUrl && confirmed })
      else if (action.kind === 'delete') await mutateWebsite(`/api/websites/${action.site.id}`, 'DELETE')
      else await mutateWebsite(`/api/websites/${action.site.id}`, 'PATCH', { paused: !action.site.paused })
      saved(action.kind === 'delete' ? "האתר וההיסטוריה נמחקו." : action.kind === 'create' ? "האתר נוסף בהצלחה." : "השינויים נשמרו בהצלחה.")
    } catch (failure) { setError(mutationMessage(failure)); setBusy(false) }
  }
  return <dialog ref={dialog} className="management-dialog" aria-labelledby="management-title" aria-describedby="management-description" onCancel={event => { event.preventDefault(); if (!busy) close() }}><button className="dialog-close" aria-label={t("סגירת חלונית")} disabled={busy} onClick={close}><X size={20} /></button><h2 id="management-title">{title}</h2><p id="management-description">{isForm ? t("שמרי שם ברור וכתובת מלאה של האתר שתרצי לנטר.") : action.kind === 'delete' ? t("המחיקה מסירה לצמיתות את האתר ואת כל תוצאות הבדיקות שלו.") : t("השהיה עוצרת בדיקות אוטומטיות ושומרת את ההיסטוריה. ניתן להפעיל בדיקה ידנית גם בזמן השהיה.")}</p>{action.kind !== 'create' && <p className="management-target"><strong>{action.site.name}</strong><bdi dir="ltr">{action.site.url}</bdi></p>}<form onSubmit={submit} noValidate aria-busy={busy}><fieldset disabled={busy}>
    {isForm && <><label className="form-field"><span>{t("שם האתר")}</span><input name="name" autoFocus required maxLength={120} value={name} onChange={event => setName(event.target.value)} autoComplete="off" /><small>{t("עד 120 תווים")}</small></label><label className="form-field"><span>{t("כתובת האתר")}</span><input name="url" type="url" dir="ltr" required maxLength={2048} value={url} onChange={event => { setUrl(event.target.value); setConfirmed(false) }} autoComplete="url" spellCheck={false} /><small>{t("אפשר להזין כתובת HTTP או HTTPS של דומיין ציבורי. כתובות פנימיות ומקומיות ופורטים מיוחדים חסומים.")}</small></label></>}
    {(changedUrl || action.kind === 'delete') && <label className="confirm-field"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>{action.kind === 'delete' ? t("אני מאשרת למחוק את האתר ואת כל ההיסטוריה שלו. אי אפשר לבטל פעולה זו.") : t("אני מאשרת ששינוי הכתובת ימחק את כל היסטוריית האתר.")}</span></label>}
    {error && <p className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{t(error)}</p>}
    <div className="dialog-actions"><Button type="button" onClick={close}>{t("ביטול")}</Button><Button type="submit" variant="primary" disabled={busy || ((changedUrl || action.kind === 'delete') && !confirmed)}>{busy ? t("שומרת…") : action.kind === 'delete' ? t("מחיקה לצמיתות") : t("שמירה")}</Button></div></fieldset></form></dialog>
}
