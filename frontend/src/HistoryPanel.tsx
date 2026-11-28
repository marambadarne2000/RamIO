import { Button, CheckReason, EmptyState, StatusBadge } from './components'
import { dateTime, number } from './format'
import { t } from './i18n'
import type { History } from './types'

export const HISTORY_PAGE_SIZE = 20
export const MAX_HISTORY_PAGE = 500
export function HistoryPanel({ history, name, page, goPage }: { history: History; name: string; page: number; goPage: (page: number) => void }) {
  const lastPage = Math.min(MAX_HISTORY_PAGE, Math.max(0, Math.ceil(history.total / HISTORY_PAGE_SIZE) - 1))
  return <section className="panel history-panel"><div className="panel-heading"><div><p className="eyebrow">{t('כל בדיקה נשמרת')}</p><h2>{t('היסטוריית בדיקות')}</h2></div><span className="muted">{number(history.total)} {t('בטווח')}</span></div>
    <div className="history-summary"><p>{t('בדיקות מוצלחות')}: <b>{number(history.summary.successfulChecks)}</b></p><p>{t('בדיקות שנכשלו')}: <b>{number(history.summary.failedChecks)}</b></p><p>{t('זמן תגובה ממוצע')}: <bdi>{number(history.summary.avgResponseTimeMs)}{history.summary.avgResponseTimeMs !== null && ' ms'}</bdi></p><small>{t('הסיכום והגרף מחושבים מכל הבדיקות בטווח, ולא רק מהעמוד המוצג.')}</small></div>
    {history.items.length ? <><div className="table-scroll" role="region" aria-label={t('היסטוריית בדיקות — אפשר לגלול אופקית')} tabIndex={0}><table className="history-table"><caption className="sr-only">{t('היסטוריית הבדיקות של')} {name}</caption><thead><tr>{['מועד', 'תוצאה', 'HTTP', 'זמן תגובה', 'משך ניסיון הבדיקה', 'מקור הבדיקה', 'פרטים'].map(label => <th scope="col" key={label}>{label === 'HTTP' ? label : t(label)}</th>)}</tr></thead><tbody>{history.items.map(check => <tr key={check.id} data-check-id={check.id}><td><time dateTime={check.checkedAt}>{dateTime(check.checkedAt)}</time></td><td><StatusBadge status={check.status} /></td><td className="numeric"><bdi dir="ltr">{check.httpStatus ?? '—'}</bdi></td><td className="numeric"><bdi dir="ltr">{number(check.responseTimeMs)}{check.responseTimeMs !== null && ' ms'}</bdi></td><td className="numeric"><bdi dir="ltr">{number(check.attemptDurationMs)} ms</bdi></td><td>{t(check.trigger === 'SCHEDULED' ? 'אוטומטית' : 'ידנית')}</td><td><CheckReason type={check.errorType} httpStatus={check.httpStatus} /></td></tr>)}</tbody></table></div>
    <nav className="history-pagination" aria-label={t('דפדוף בהיסטוריה')}><Button onClick={() => goPage(0)} disabled={page === 0}>{t('הראשון')}</Button><Button onClick={() => goPage(page - 1)} disabled={page === 0}>{t('הקודם')}</Button><span role="status" aria-live="polite">{t('עמוד {0} מתוך {1}', number(page + 1), number(lastPage + 1))} · <bdi>{number(history.offset + 1)}–{number(history.offset + history.items.length)}</bdi></span><Button onClick={() => goPage(page + 1)} disabled={!history.hasMore || page >= MAX_HISTORY_PAGE}>{t('הבא')}</Button></nav>
    {page >= MAX_HISTORY_PAGE && history.hasMore && <p className="panel-footnote">{t('הגעת למגבלת הדפדוף. צמצמי את טווח הזמן כדי לראות בדיקות נוספות.')}</p>}</> : <EmptyState title={t('אין בדיקות בטווח שנבחר')} description={t('לא נשמרו בדיקות בטווח הזמן הנבחר. אפשר להריץ בדיקה חדשה באמצעות בדיקה עכשיו.')} />}
  </section>
}
