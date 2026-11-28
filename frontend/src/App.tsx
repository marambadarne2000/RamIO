import {AdvancedReviewsPage} from './AdvancedReviewsPage'
import { getLanguage, languages, setLanguage, t, useLanguage } from './i18n'
import { Component, useEffect, useRef, useState } from 'react'
import type { Language } from './i18n'
import type { ErrorInfo, ReactNode } from 'react'
import { Activity, ArrowLeft, ArrowUpLeft, CheckCircle, ChevronLeft, Clock, ExternalLink, Globe, Info, LayoutDashboard, Menu, Pause, RefreshCw, Search, X } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router'
import { AuditControls } from './AuditControls'
import { SolutionsPage } from './SolutionsPage'
import { DiagnosticsPage } from './DiagnosticsPage'
import { SystemScanPage } from './SystemScanPage'
import { ScenariosPage } from './ScenariosPage'
import { RequirementsPage } from './RequirementsPage'
import { MonitoringStatus } from './MonitoringStatus'
import { ManualCheckButton } from './ManualCheckButton'
import { ManagementDialog } from './management'
import type { ManagementAction } from './management'
import { rangeQuery, useResource } from './api'
import { Button, EmptyState, ErrorState, LoadingState, MetricCard, PageHeading, ResponseChart, SiteTable, StatusBadge } from './components'
import { HistoryPanel, HISTORY_PAGE_SIZE, MAX_HISTORY_PAGE } from './HistoryPanel'
import { dateTime, number, rangeLabels, relativeTime } from './format'
import type { Dashboard, History, RangeKey, Website } from './types'

function Brand() {
  return <Link to="/" className="brand" aria-label={t("RamI/O — חזרה לסקירה")}><span className="brand-symbol"><Activity size={24} strokeWidth={1.8} aria-hidden="true" /></span><span><b dir="ltr">Ram<span>I/O</span></b><small>{t("הדופק של האתרים שלך")}</small></span></Link>
}

function Navigation({ close, help }: { close?: () => void; help: () => void }) {
  return <><div className="sidebar-top"><Brand /><p className="nav-caption">{t("מרחב העבודה")}</p><nav aria-label={t("ניווט ראשי")}><NavLink to="/" end onClick={close}><LayoutDashboard size={19} aria-hidden="true" /><span>{t("סקירה כללית")}</span><ChevronLeft size={15} className="nav-arrow" aria-hidden="true" /></NavLink><NavLink to="/scan" onClick={close}><Activity size={19} aria-hidden="true" /><span>{t("בדיקת מערכת מקישור")}</span></NavLink><NavLink to="/websites" onClick={close}><Globe size={19} aria-hidden="true" /><span>{t("האתרים שלי")}</span><ChevronLeft size={15} className="nav-arrow" aria-hidden="true" /></NavLink></nav></div>
  <div className="sidebar-bottom"><div className="sidebar-note"><span className="note-orbit" aria-hidden="true"><Activity size={25} strokeWidth={1.4} /></span><strong>{t("כל בדיקה מספרת משהו.")}</strong><p>{t("תמונה אמיתית של מה שקורה באתר, לאורך זמן.")}</p></div><button className="help-link" onClick={() => { close?.(); help() }}><Info size={17} aria-hidden="true" />{t("מדריך למדדים")}<ArrowUpLeft size={15} aria-hidden="true" /></button><div className="workspace-person"><span className="avatar">{t("מ")}</span><span><strong>{t("המרחב של מראם")}</strong><small>{t("מעקב אישי אחר אתרים")}</small></span></div></div></>
}

function AppLayout({ children }: { children: ReactNode }) {
  const location = useLocation()
  const today = new Date()
  const localDay = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const mobile = useRef<HTMLDialogElement>(null)
  const help = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLElement>(null)
  useEffect(() => { main.current?.focus({ preventScroll: true }); window.scrollTo(0, 0) }, [location.pathname])
  const showHelp = () => help.current?.showModal()
  return <div className="app-shell"><a className="skip-link" href="#main-content">{t("דילוג לתוכן")}</a><aside className="sidebar"><Navigation help={showHelp} /></aside>
    <dialog ref={mobile} className="mobile-navigation" aria-label={t("תפריט ניווט")}><button className="dialog-close" onClick={() => mobile.current?.close()} aria-label={t("סגירת תפריט")}><X size={21} /></button><Navigation close={() => mobile.current?.close()} help={showHelp} /></dialog>
    <div className="workspace"><header className="topbar"><div className="topbar-start"><button className="mobile-menu" onClick={() => mobile.current?.showModal()} aria-label={t("פתיחת תפריט ניווט")}><Menu size={22} /></button><div className="breadcrumb"><span>{t("מרחב העבודה")}</span><ChevronLeft size={13} aria-hidden="true" /><strong>{location.pathname === '/scan' ? t("בדיקת מערכת מקישור") : location.pathname.startsWith('/websites') ? t("האתרים שלי") : t("סקירה כללית")}</strong></div></div><div className="topbar-meta"><label className="language-picker"><Globe size={15} aria-hidden="true" /><span className="sr-only">{t('שפה')}</span><select aria-label={t('שפה')} value={getLanguage()} onChange={event => setLanguage(event.target.value as Language)}>{languages.map(language => <option key={language.code} value={language.code} lang={language.code}>{language.name}</option>)}</select></label><span className="personal-label"><span aria-hidden="true" />{t("סביבה אישית")}</span><time dateTime={localDay}>{new Intl.DateTimeFormat(getLanguage(), { day: 'numeric', month: 'long', year: 'numeric' }).format(today)}</time></div></header>
      <main id="main-content" className="main-content" ref={main} tabIndex={-1}>{children}<MonitoringStatus /></main><footer className="app-footer"><span dir="ltr">RamI/O</span><span>{t("תמיד עדיף לדעת.")}</span><button onClick={showHelp}>{t("איך לקרוא את הנתונים?")}<ArrowUpLeft size={13} aria-hidden="true" /></button></footer></div>
    <dialog ref={help} className="help-dialog" aria-labelledby="help-title" onClick={event => { if (event.target === event.currentTarget) help.current?.close() }}><button className="dialog-close" onClick={() => help.current?.close()} aria-label={t("סגירת המדריך")}><X size={21} /></button><span className="eyebrow">{t("קצת בהירות")}</span><h2 id="help-title">{t("מה הנתונים מספרים?")}</h2><p>{t("הבדיקות משקפות את התגובה שקיבלנו מהשרת, ואת הזמן שלקח לו להגיב.")}</p><dl><dt>{t("סריקה מפורטת")}</dt><dd>{t("הסריקה מוגבלת לעד 6 עמודים ו־30 יעדים באותו מקור, עד 90 שניות. אינה מריצה JavaScript, שולחת טפסים או בודקת התחברות ורכישות.")}</dd><dt>{t("תגובה תקינה")}</dt><dd>{t("האתר החזיר קוד HTTP בטווח 200–299. זו בדיקת תגובת השרת; תקינות כל הפעולות בתוך האתר אינה נבדקת כאן.")}</dd><dt>{t("זמן תגובה")}</dt><dd>{t("הזמן עד קבלת כותרות התשובה, במילישניות. ממוצע כולל את כל בדיקות HTTP שבהן התקבלה מדידה.")}</dd><dt>{t("אחוז בדיקות מוצלחות")}</dt><dd>{t("חלקן של הבדיקות התקינות מתוך כל הבדיקות בטווח הזמן שנבחר.")}</dd><dt>{t("מידע ישן")}</dt><dd>{t("הבדיקה האחרונה התבצעה לפני עשר דקות או יותר. זהו מצב אחרון ידוע, וייתכן שהשתנה מאז.")}</dd><dt>{t("אין נתונים")}</dt><dd>{t("קו או מקטע ריק מעידים שאין מדידות בטווח הזה. כשל רשת אינו נחשב לזמן תגובה של אפס.")}</dd></dl><Button variant="primary" onClick={() => help.current?.close()}>{t("הבנתי, תודה")}<ArrowLeft size={16} aria-hidden="true" /></Button></dialog>
  </div>
}

function useRange() {
  const [search, setSearch] = useSearchParams()
  const raw = search.get('range')
  const range: RangeKey = raw === 'week' || raw === 'month' ? raw : 'day'
  const [anchor, setAnchor] = useState(() => new Date())
  const choose = (value: RangeKey) => { setSearch(value === 'day' ? {} : { range: value }); setAnchor(new Date()) }
  const refresh = () => setAnchor(new Date())
  return { range, choose, refresh, query: rangeQuery(range, anchor) }
}

function RangeToolbar({ range, choose, refresh, loading }: { range: RangeKey; choose: (range: RangeKey) => void; refresh: () => void; loading: boolean }) {
  return <div className="range-toolbar"><label className="select-field"><Clock size={15} aria-hidden="true" /><span className="sr-only">{t("טווח זמן")}</span><select value={range} onChange={event => choose(event.target.value as RangeKey)} aria-label={t("טווח זמן")}><option value="day">{t("24 שעות אחרונות")}</option><option value="week">{t("7 ימים אחרונים")}</option><option value="month">{t("30 ימים אחרונים")}</option></select></label><Button onClick={refresh} disabled={loading} aria-label={t("רענון נתונים")}><RefreshCw size={15} className={loading ? 'spin' : ''} aria-hidden="true" /><span>{t("רענון")}</span></Button></div>
}

function DashboardPage() {
  const [checkNotice, setCheckNotice] = useState(false)
  useTitle(t("סקירה כללית"))
  const filter = useRange()
  const resource = useResource<Dashboard>(`/api/dashboard?${filter.query}`)
  const data = resource.data
  return <><PageHeading eyebrow={t("נעים לראות אותך, מראם")} title={t("תמונה ברורה. ראש שקט.")} description={t("האתרים שלך, זמני התגובה וכל מה שכדאי לדעת — במבט אחד.")}><RangeToolbar {...filter} refresh={() => { filter.refresh(); resource.reload() }} loading={resource.loading} /></PageHeading>
    {checkNotice && <p className="success-notice" role="status">{t("הבדיקה הסתיימה והתוצאה נשמרה. המדדים עודכנו.")}</p>}{resource.loading ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> : data && <>
      <div className="overview-ribbon"><span className="ribbon-icon"><Activity size={22} aria-hidden="true" /></span><div><strong>{data.websites.total === 0 ? t("המרחב שלך מוכן למעקב") : t("{0} אתרים במעקב. כל התוצאות במקום אחד.", number(data.websites.total))}</strong><p>{data.websites.activeStale > 0 ? t("{0} אתרים פעילים עם מידע ישן — מצב הבדיקה האחרונה מוצג לצד זמן המדידה.", number(data.websites.activeStale)) : t("התוצאות מוצגות כפי שנמדדו, בטווח הזמן שבחרת.")}</p></div><span className="ribbon-stamp"><span className="tiny-dot" />{t("נתונים אמיתיים")}</span></div>
      <section className="metric-grid" aria-label={t("מדדי סיכום")}><MetricCard label={t("אתרים במעקב")} value={number(data.websites.total)} detail={t("{0} פעילים · {1} מושהים", number(data.websites.active), number(data.websites.paused))} icon={<Globe size={19} aria-hidden="true" />} /><MetricCard label={t("בדיקות בטווח")} value={number(data.checks.totalChecks)} detail={t(rangeLabels[filter.range])} icon={<Activity size={19} aria-hidden="true" />} tone="peach" /><MetricCard label={t("בדיקות מוצלחות")} value={number(data.checks.successRatePercent, 1)} unit={data.checks.successRatePercent !== null ? '%' : undefined} detail={data.checks.totalChecks ? t("{0} מתוך {1} בדיקות", number(data.checks.successfulChecks), number(data.checks.totalChecks)) : t("אין בדיקות בטווח שנבחר")} icon={<CheckCircle size={19} aria-hidden="true" />} tone="green" /><MetricCard label={t("זמן תגובה ממוצע")} value={number(data.checks.avgResponseTimeMs)} unit={data.checks.avgResponseTimeMs !== null ? 'ms' : undefined} detail={data.checks.responseTimeSamples ? t("מבוסס על {0} מדידות HTTP", number(data.checks.responseTimeSamples)) : t("ממתינים למדידה בטווח הנבחר")} icon={<Clock size={19} aria-hidden="true" />} tone="sand" /></section>
      <div className="dashboard-panels"><section className="panel response-panel"><div className="panel-heading"><div><p className="eyebrow">{t("ביצועים לאורך זמן")}</p><h2>{t("קצב התגובה")}</h2></div><span className="unit-pill">{t("מילישניות · ms")}</span></div><ResponseChart buckets={data.responseTimeSeries} onWiden={filter.range === 'day' ? () => filter.choose('week') : undefined} /></section><section className="panel health-panel"><div className="panel-heading"><div><p className="eyebrow">{t("המצב האחרון הידוע")}</p><h2>{t("תמונת מצב")}</h2></div><Globe size={19} className="muted" aria-hidden="true" /></div><div className="health-orbit"><div><span>{number(data.websites.total)}</span><small>{data.websites.total === 1 ? t("אתר במעקב") : t("אתרים במעקב")}</small></div></div><ul className="health-list"><li><span><i className="health-dot green" />{t("תגובה תקינה")}</span><b>{number(data.websites.latestUp)}</b></li><li><span><i className="health-dot red" />{t("בדיקה נכשלה")}</span><b>{number(data.websites.latestDown)}</b></li><li><span><i className="health-dot amber" />{t("הפניה")}</span><b>{number(data.websites.latestRedirect)}</b></li><li><span><i className="health-dot neutral" />{t("טרם נבדק")}</span><b>{number(data.websites.notChecked)}</b></li></ul><p className="panel-footnote">{t("כולל אתרים מושהים. זמן הבדיקה מופיע לצד כל אתר.")}</p></section></div>
      <section className="panel sites-panel"><div className="panel-heading"><div><p className="eyebrow">{t("מבט מקרוב")}</p><h2>{t("האתרים שלך")}</h2></div><Link className="text-link" to="/websites">{t("לכל האתרים")}<ArrowUpLeft size={16} aria-hidden="true" /></Link></div>{data.monitoredWebsites.length ? <SiteTable sites={data.monitoredWebsites} onChecked={() => { setCheckNotice(true); filter.refresh(); resource.reload() }} /> : <EmptyState icon="globe" title={t("עדיין אין אתרים במעקב")} description={t("כאן יופיעו האתרים הרשומים במערכת והבדיקה האחרונה של כל אחד מהם.")}><Link className="button button-primary" to="/websites">{t("הוספת אתר")}</Link></EmptyState>}</section>
      <p className="data-timestamp"><span className="tiny-dot" />{t("הנתונים נטענו ב־")}{dateTime(data.generatedAt)}</p>
    </>}
  </>
}

function WebsitesPage() {
  useTitle(t("האתרים שלי"))
  const resource = useResource<Website[]>('/api/websites')
  const [action, setAction] = useState<ManagementAction | null>(null)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState('all')
  const sites = resource.data ?? []
  const filtered = sites.filter(site => (scope === 'all' || (scope === 'paused' ? site.paused : !site.paused)) && `${site.name} ${site.url}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  return <><PageHeading eyebrow={t("כל האתרים, מקום אחד")} title={t("האתרים שלי")} description={t("המצב האחרון הידוע, זמני התגובה והדרך להיסטוריה של כל אתר.")}><div className="range-toolbar"><Button onClick={resource.reload} disabled={resource.loading}><RefreshCw size={15} aria-hidden="true" />{t("רענון נתונים")}</Button><Button variant="primary" onClick={() => { setNotice(''); setAction({ kind: 'create' }) }} disabled={resource.loading || !!resource.error || sites.length >= 10}>{t("הוספת אתר")}</Button></div></PageHeading>{notice && <p className="success-notice" role="status">{t(notice)}</p>}{action && <ManagementDialog action={action} close={() => { setAction(null); resource.reload() }} saved={message => { setNotice(message); setAction(null); resource.reload() }} />}
    {resource.loading ? <LoadingState /> : resource.error ? <ErrorState message={resource.error.message} retry={resource.reload} /> : <section className="panel"><div className="list-toolbar"><div className="filter-tabs" role="group" aria-label={t("סינון אתרים")}>{[{ key: 'all', label: t("כל האתרים") }, { key: 'active', label: t("פעילים") }, { key: 'paused', label: t("מושהים") }].map(tab => <button key={tab.key} aria-pressed={scope === tab.key} onClick={() => setScope(tab.key)}>{tab.label}</button>)}</div><label className="search-field"><Search size={17} aria-hidden="true" /><span className="sr-only">{t("חיפוש לפי שם או כתובת")}</span><input type="search" placeholder={t("חיפוש אתר או כתובת…")} value={search} onChange={event => setSearch(event.target.value)} /></label></div><div className="list-caption"><span>{t("מספר אתרים: {0}", number(filtered.length))}</span><span>{t("עד 10 אתרים במעקב")}</span></div>{filtered.length ? <SiteTable sites={filtered} onChecked={() => { setNotice("הבדיקה הסתיימה והתוצאה נשמרה. המדדים עודכנו."); resource.reload() }} onAction={value => { setNotice(''); setAction(value) }} /> : <EmptyState icon="globe" title={sites.length ? t("לא מצאנו אתר מתאים") : t("עדיין אין אתרים במעקב")} description={sites.length ? t("אפשר לנסות שם אחר או לשנות את הסינון.") : t("אתרים שיירשמו במערכת יופיעו כאן יחד עם התוצאה האחרונה שלהם.")}>{sites.length > 0 && <Button onClick={() => { setSearch(''); setScope('all') }}>{t("ניקוי החיפוש והסינון")}</Button>}</EmptyState>}</section>}
  </>
}

function WebsitePage() {
  const { id } = useParams()
  const validId = Boolean(id && /^[1-9]\d{0,17}$/.test(id))
  const filter = useRange()
  const [historyParams, setHistoryParams] = useSearchParams()
  const rawPage = Number(historyParams.get('page') ?? 1)
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= MAX_HISTORY_PAGE + 1 ? rawPage - 1 : 0
  const goPage = (next: number, replace = false) => {
    setHistoryParams(current => { const params = new URLSearchParams(current); if (next <= 0) params.delete('page'); else params.set('page', String(next + 1)); return params }, { replace })
  }
  const site = useResource<Website>(validId ? `/api/websites/${id}` : null)
  const history = useResource<History>(validId ? `/api/websites/${id}/checks?${filter.query}&limit=${HISTORY_PAGE_SIZE}&offset=${page * HISTORY_PAGE_SIZE}` : null)
  useEffect(() => {
    if (!history.loading && history.data) {
      const last = Math.min(MAX_HISTORY_PAGE, Math.max(0, Math.ceil(history.data.total / HISTORY_PAGE_SIZE) - 1))
      if (page > last) goPage(last, true)
    }
  }, [history.loading, history.data, page])
  useTitle(!validId || site.error?.status === 404 ? t("האתר לא נמצא") : site.data?.name ?? t("פרטי אתר"))
  if (!validId || site.error?.status === 404) return <NotFoundPage website />
  const data = site.data
  return <><Link className="back-link" to="/websites"><ArrowLeft size={15} aria-hidden="true" />{t("לכל האתרים")}</Link><PageHeading eyebrow={t("מבט מקרוב")} title={data?.name ?? t("פרטי האתר")} description={data ? <bdi className="detail-url" dir="ltr" title={data.url}>{new URL(data.url).origin}{new URL(data.url).pathname}</bdi> : t("טוענת את פרטי האתר…")}><div className="detail-toolbar">{data && <Link className="button button-primary" to={`/websites/${data.id}/diagnostics`}>{t("דשבורד אבחון")}</Link>}{data && <ManualCheckButton id={data.id} onComplete={() => { goPage(0); filter.refresh(); site.reload(); history.reload() }} />}<RangeToolbar {...filter} refresh={() => { goPage(0); filter.refresh(); site.reload(); history.reload() }} loading={site.loading || history.loading} /></div></PageHeading>
    {site.loading ? <LoadingState /> : site.error ? <ErrorState message={site.error.message} retry={site.reload} /> : data && <><div className="detail-banner"><div className="detail-status"><StatusBadge status={data.status} />{data.paused && <span className="meta-badge"><Pause size={12} aria-hidden="true" />{t("מושהה")}</span>}{data.stale && <span className="meta-badge stale"><Clock size={12} aria-hidden="true" />{t("המידע מהבדיקה האחרונה ישן")}</span>}</div><a href={data.url} className="text-link" target="_blank" rel="noopener noreferrer">{t("פתיחת האתר")}<ExternalLink size={14} aria-hidden="true" /></a></div>
      <section id="audits" className="audit-workspace" aria-label={t("סריקות ודוחות")}><AuditControls id={data.id} /><AuditControls id={data.id} browser /></section>
      <section className="metric-grid" aria-label={t("בדיקה אחרונה")}><MetricCard label={t("קוד HTTP אחרון")} value={number(data.lastCheck?.httpStatus)} detail={t("התגובה האחרונה שהתקבלה")} icon={<Activity size={19} aria-hidden="true" />} /><MetricCard label={t("זמן תגובה אחרון")} value={number(data.lastCheck?.responseTimeMs)} unit={data.lastCheck?.responseTimeMs != null ? 'ms' : undefined} detail={t("עד קבלת כותרות התשובה")} icon={<Clock size={19} aria-hidden="true" />} tone="peach" /><MetricCard label={t("מועד הבדיקה")} value={data.lastCheck ? relativeTime(data.lastCheck.checkedAt) : t("טרם נבדק")} detail={data.lastCheck ? dateTime(data.lastCheck.checkedAt) : t("אין עדיין תוצאה שמורה")} icon={<Clock size={19} aria-hidden="true" />} tone="sand" /><MetricCard label={t("בדיקות בטווח")} value={history.data ? number(history.data.total) : '—'} detail={t(rangeLabels[filter.range])} icon={<CheckCircle size={19} aria-hidden="true" />} tone="green" /></section>
      {history.loading ? <div className="skeleton skeleton-panel" role="status" aria-label={t("טוענת היסטוריה")} /> : history.error ? <ErrorState message={history.error.message} retry={history.reload} /> : history.data && <><section className="panel"><div className="panel-heading"><div><p className="eyebrow">{t("הקצב של האתר")}</p><h2>{t("זמני תגובה")}</h2></div><span className="unit-pill">{t(rangeLabels[filter.range])}</span></div><ResponseChart buckets={history.data.responseTimeSeries} onWiden={filter.range === 'day' ? () => filter.choose('week') : undefined} /></section><HistoryPanel history={history.data} name={data.name} page={page} goPage={goPage} /></>}
    </>}
  </>
}

function NotFoundPage({ website = false }: { website?: boolean }) {
  useTitle(t("העמוד לא נמצא"))
  return <section className="not-found panel"><span className="eyebrow">{t("אפשר לחזור למסלול")}</span><h1>{website ? t("האתר הזה לא נמצא.") : t("העמוד הזה לא נמצא.")}</h1><p>{website ? t("ייתכן שהאתר הוסר מהמערכת או שהקישור אינו מעודכן.") : t("נראה שהכתובת אינה קיימת במרחב העבודה.")}</p><Link className="button button-primary" to="/websites">{t("חזרה לאתרים שלי")}<ArrowLeft size={16} aria-hidden="true" /></Link></section>
}

function useTitle(title: string) { useEffect(() => { document.title = `${title} · RamI/O` }, [title]) }

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('RamI/O render failure', error, info.componentStack) }
  render() { return this.state.failed ? <div className="fatal-error"><ErrorState message={t("אירעה שגיאה בתצוגה. רענון הדף יאפשר לנסות שוב.")} retry={() => window.location.reload()} /></div> : this.props.children }
}

export function App() {
  useLanguage()
  return <AppErrorBoundary><AppLayout><Routes><Route path="/" element={<DashboardPage />} /><Route path="/websites" element={<WebsitesPage />} /><Route path="/scan" element={<SystemScanPage />} /><Route path="/websites/:id" element={<WebsitePage />} /><Route path="/websites/:id/solutions" element={<SolutionsPage />} /><Route path="/websites/:id/diagnostics" element={<DiagnosticsPage />} /><Route path="/websites/:id/scenarios" element={<ScenariosPage />} /><Route path="/websites/:id/requirements" element={<RequirementsPage />} /><Route path="/websites/:id/reviews" element={<AdvancedReviewsPage />} /><Route path="*" element={<NotFoundPage />} /></Routes></AppLayout></AppErrorBoundary>
}
