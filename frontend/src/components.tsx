import { t } from './i18n'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Activity, AlertCircle, ArrowUpLeft, Clock, Globe, Pause, RefreshCw } from 'lucide-react'
import { Link } from 'react-router'
import { dateTime, errorLabels, number, relativeTime, shortDate } from './format'
import type { Status, TimeBucket, Website } from './types'
import { WebsiteActions } from './management'
import type { ManagementAction } from './management'

import { ManualCheckButton } from './ManualCheckButton'

export function Button({ children, className = '', variant = 'secondary', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>
}

export function StatusBadge({ status }: { status: Status }) {
  const labels: Record<Status, string> = { UP: t("תגובת HTTP תקינה"), DOWN: t("בדיקה נכשלה"), REDIRECT: t("הפניה"), NOT_CHECKED: t("טרם נבדק") }
  return <span className={`status-badge status-${status.toLowerCase()}`}><span className="status-dot" aria-hidden="true" />{labels[status]}</span>
}

export function PageHeading({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: ReactNode; children?: ReactNode }) {
  return <header className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-description">{description}</p></div>{children && <div className="heading-actions">{children}</div>}</header>
}

export function EmptyState({ title, description, children, icon = 'chart' }: { title: string; description: string; children?: ReactNode; icon?: 'chart' | 'globe' }) {
  const Icon = icon === 'chart' ? Activity : Globe
  return <div className="empty-state"><span className="empty-icon"><Icon size={25} strokeWidth={1.5} aria-hidden="true" /></span><h3>{title}</h3><p>{description}</p>{children}</div>
}

export function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <section className="error-state" role="alert"><span className="empty-icon"><AlertCircle size={26} aria-hidden="true" /></span><h2>{t("ננסה שוב בעוד רגע?")}</h2><p>{t(message)}</p><Button onClick={retry}><RefreshCw size={16} aria-hidden="true" />{t("ניסיון נוסף")}</Button></section>
}

export function LoadingState() {
  return <div className="loading-state" role="status" aria-label={t("טוענת נתונים")}><span className="sr-only">{t("טוענת את הנתונים מהמערכת…")}</span><div className="metric-grid" aria-hidden="true">{[1, 2, 3, 4].map(item => <div className="skeleton skeleton-card" key={item} />)}</div><div className="skeleton skeleton-panel" aria-hidden="true" /></div>
}

export function MetricCard({ label, value, unit, detail, icon, tone = 'clay' }: { label: string; value: string; unit?: string; detail: string; icon: ReactNode; tone?: string }) {
  return <article className={`metric-card metric-${tone}`}><div className="metric-top"><span>{label}</span><span className="metric-icon">{icon}</span></div><div className="metric-value" dir="ltr">{value}{unit && <small>{unit}</small>}</div><p>{detail}</p></article>
}

export function SiteTable({ sites, compact = false, onAction, onChecked }: { sites: Website[]; compact?: boolean; onAction?: (action: ManagementAction) => void; onChecked?: () => void }) {
  return <div className="table-scroll" role="region" aria-label={t("פרטי האתרים — אפשר לגלול אופקית")} tabIndex={0}><table className="site-table"><caption className="sr-only">{t("האתרים שבמעקב ותוצאות הבדיקה האחרונות")}</caption><thead><tr><th scope="col">{t("אתר")}</th><th scope="col">{t("מצב אחרון")}</th><th scope="col">HTTP</th><th scope="col">{t("זמן תגובה")}</th>{!compact && <th scope="col">{t("בדיקה אחרונה")}</th>}<th scope="col"><span className="sr-only">{t("פרטים")}</span></th>{(onAction || onChecked) && <th scope="col">{t("פעולות")}</th>}</tr></thead><tbody>{sites.map(site => <tr key={site.id}><th scope="row"><Link to={`/websites/${site.id}`} className="site-identity"><span className="site-mark" aria-hidden="true">{new URL(site.url).hostname.charAt(0).toUpperCase()}</span><span><strong>{site.name}</strong><bdi className="site-url">{new URL(site.url).hostname}{new URL(site.url).pathname !== '/' ? new URL(site.url).pathname : ''}</bdi></span></Link></th><td><div className="status-stack"><StatusBadge status={site.status} />{site.paused ? <span className="meta-badge"><Pause size={11} aria-hidden="true" />{t("מושהה")}</span> : site.stale && <span className="meta-badge stale"><Clock size={11} aria-hidden="true" />{t("מידע ישן")}</span>}</div></td><td><span className="numeric code-value">{site.lastCheck?.httpStatus ?? '—'}</span></td><td><span className="numeric">{number(site.lastCheck?.responseTimeMs)}{site.lastCheck?.responseTimeMs != null && <small> ms</small>}</span></td>{!compact && <td className="last-checked">{site.lastCheck ? <time dateTime={site.lastCheck.checkedAt} title={dateTime(site.lastCheck.checkedAt)}>{relativeTime(site.lastCheck.checkedAt)}</time> : t("עדיין אין בדיקה")}</td>}<td><Link className="icon-link" to={`/websites/${site.id}`} aria-label={t("פתיחת פרטי {0}", site.name)}><ArrowUpLeft size={18} aria-hidden="true" /></Link></td>{(onAction || onChecked) && <td><div className="website-controls"><Link className="button button-primary scan-link" to={`/websites/${site.id}/diagnostics`}>{t("דשבורד אבחון")}</Link>{onChecked && <ManualCheckButton id={site.id} onComplete={onChecked} />}{onAction && <WebsiteActions site={site} onAction={onAction} />}</div></td>}</tr>)}</tbody></table></div>
}

export function ResponseChart({ buckets, onWiden }: { buckets: TimeBucket[]; onWiden?: () => void }) {
  const valid = buckets.filter(bucket => bucket.avgResponseTimeMs !== null)
  if (valid.length === 0) return <EmptyState title={t("עדיין אין זמני תגובה בטווח הזה")} description={t("כאן יוצגו זמני התגובה לאחר שתתקבל בדיקת HTTP. אפשר לנסות טווח זמן רחב יותר.")}>{onWiden && <Button variant="ghost" onClick={onWiden}>{t("מעבר ל־7 ימים")}<ArrowUpLeft size={15} aria-hidden="true" /></Button>}</EmptyState>
  const width = 760, height = 220, padding = 34
  const maximum = Math.max(...valid.map(bucket => bucket.avgResponseTimeMs ?? 0), 1) * 1.2
  const x = (index: number) => padding + (index / Math.max(buckets.length - 1, 1)) * (width - padding * 2)
  const y = (value: number) => height - padding - value / maximum * (height - padding * 2)
  let penDown = false
  const path = buckets.map((bucket, index) => {
    if (bucket.avgResponseTimeMs === null) { penDown = false; return '' }
    const point = `${penDown ? 'L' : 'M'}${x(index)},${y(bucket.avgResponseTimeMs)}`
    penDown = true
    return point
  }).join(' ')
  return <div className="chart-wrap"><svg className="response-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t("זמני תגובה: {0} מקטעים עם מדידות. יחידות במילישניות.", valid.length)}>
    <title>{t("זמן תגובה ממוצע במילישניות")}</title>
    {[0, .25, .5, .75, 1].map(tick => <g key={tick}><line x1={padding} x2={width - padding} y1={y(maximum * tick)} y2={y(maximum * tick)} className="chart-grid" /><text x={padding - 8} y={y(maximum * tick) + 4} textAnchor="end" className="chart-label">{number(maximum * tick)}</text></g>)}
    <path d={path} className="chart-line" />{buckets.map((bucket, index) => bucket.avgResponseTimeMs !== null && <circle key={bucket.from} cx={x(index)} cy={y(bucket.avgResponseTimeMs)} r="4.5" className="chart-point"><title>{shortDate(bucket.from)}: {number(bucket.avgResponseTimeMs, 2)} ms · {bucket.responseTimeSamples}{t("מדידות")}</title></circle>)}
  </svg><div className="chart-axis" dir="ltr"><span>{shortDate(buckets[0].from)}</span><span>{shortDate(buckets[buckets.length - 1].to)}</span></div><p className="chart-note"><span className="legend-dot" />{t("ממוצע זמן תגובה · פער בקו מציין מקטע ללא מדידות")}</p>
  <details className="chart-data"><summary>{t("הצגת נתוני הגרף בטבלה")}</summary><div className="table-scroll"><table><caption className="sr-only">{t("נתוני גרף זמני התגובה")}</caption><thead><tr><th scope="col">{t("תחילת מקטע")}</th><th scope="col">{t("דגימות HTTP")}</th><th scope="col">{t("ממוצע")}</th></tr></thead><tbody>{buckets.map(bucket => <tr key={bucket.from}><td>{dateTime(bucket.from)}</td><td>{bucket.responseTimeSamples}</td><td><bdi>{number(bucket.avgResponseTimeMs, 2)} ms</bdi></td></tr>)}</tbody></table></div></details></div>
}

export function CheckReason({ type, httpStatus }: { type: keyof typeof errorLabels | null; httpStatus?: number | null }) { return <>{type ? t(errorLabels[type]) : httpStatus && httpStatus >= 400 ? t('השרת החזיר שגיאת HTTP') : httpStatus && httpStatus >= 300 ? t('השרת החזיר הפניה') : t('התקבלה תגובת HTTP')}</> }
