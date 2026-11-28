import { assessedIssues, issueLabel } from './assessment'
import type { Assessment } from './assessment'
import { Link, useParams, useSearchParams } from 'react-router'
import { useEffect } from 'react'
import { useResource } from './api'
import { Button, EmptyState, ErrorState, LoadingState, PageHeading } from './components'
import { dateTime, number } from './format'
import { getLanguage, t } from './i18n'
import { evidenceKind, remediation } from './remediation'
import { enrichReport } from './report-evidence'
import type { EvidenceReport } from './report-evidence'
import type { Issue } from './remediation'
import type { Website } from './types'

interface Audit { state: string; report?: EvidenceReport & { assessment?:Assessment; finishedAt: string; limited: boolean; findings: Issue[] } }
export function SolutionsPage() {
  const { id } = useParams()
  const valid = !!id && /^[1-9]\d{0,17}$/.test(id)
  const [params, setParams] = useSearchParams()
  const browser = params.get('mode') !== 'static'
  const rule = params.get('rule') ?? ''
  const rawAudit = params.get('audit')
  const reportId = rawAudit && /^[1-9]\d{0,17}$/.test(rawAudit) ? rawAudit : null
  const website = useResource<Website>(valid ? `/api/websites/${id}` : null)
  const audit = useResource<Audit>(valid && (!rawAudit || reportId) ? reportId ? `/api/websites/${id}/audit/reports/${reportId}` : `/api/websites/${id}/audit${browser ? '/browser' : ''}` : null, true)
  useEffect(() => { if (audit.data?.state !== 'RUNNING') return; const timer = window.setInterval(audit.reload, 2500); return () => clearInterval(timer) }, [audit.data?.state, audit.reload])
  const language = getLanguage()
  useEffect(() => { document.title = `${t('פתרונות לממצאים')} · RamI/O` }, [language])
  const findings = (audit.data?.report?(audit.data.report.assessment?assessedIssues(audit.data.report.assessment):enrichReport(audit.data.report).findings):[]).filter(f => f.outcome !== 'PASS')
  useEffect(() => { if (audit.data?.report && rule && !findings.some(f => f.rule === rule && f.outcome !== 'PASS')) setParams(current => { const next = new URLSearchParams(current); next.delete('rule'); next.delete('page'); return next }, { replace: true }) }, [audit.data, rule, setParams])
  const ranks: Record<string, number> = { FAIL: 0, WARN: 1, SKIP: 2 }
  const selected = findings.filter(f => !rule || f.rule === rule).sort((a, b) => (ranks[a.outcome] ?? 3) - (ranks[b.outcome] ?? 3))
  const rawPage = Number(params.get('page') ?? 1)
  const lastPage = Math.max(1, Math.ceil(selected.length / 20))
  const page = Math.min(Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1, lastPage)
  const goPage = (value: number) => setParams(current => { const next = new URLSearchParams(current); if (value <= 1) next.delete('page'); else next.set('page', String(value)); return next })
  useEffect(() => { if (audit.data?.report && rawPage !== page) setParams(current => { const next = new URLSearchParams(current); if (page === 1) next.delete('page'); else next.set('page', String(page)); return next }, { replace: true }) }, [audit.data, rawPage, page, setParams])
  if (!valid) return <ErrorState message={t('האתר המבוקש לא נמצא.')} retry={() => window.location.assign('/websites')} />
  if (rawAudit && !reportId) return <ErrorState message={t('הדוח המבוקש אינו זמין.')} retry={() => setParams({ mode: browser ? 'browser' : 'static' })} />
  return <><Link className="back-link" to={`/websites/${id}#audits`}>{t('חזרה לסריקות')}</Link><PageHeading eyebrow={website.data?.name ?? 'RamI/O'} title={t('פתרונות לממצאים')} description={t('הסבר, צעדי תיקון ואימות חוזר לפי ממצאי הדוח שנבחר. ההמלצות אינן משנות את האתר הנבדק.')} />
    <div className="solution-toolbar"><label>{t('סוג בדיקה')}<select value={browser ? 'browser' : 'static'} onChange={e => setParams({ mode: e.target.value })}><option value="browser">{t('בדיקת תפקוד בדפדפן')}</option><option value="static">{t('סריקה מפורטת')}</option></select></label><label>{t('סינון ממצאים')}<select value={rule} onChange={e => setParams({ mode: browser ? 'browser' : 'static', ...(reportId ? { audit: reportId } : {}), ...(e.target.value ? { rule: e.target.value } : {}) })}><option value="">{t('כל הממצאים')}</option>{[...new Set(findings.map(f => f.rule))].map(value => <option key={value} value={value}>{remediation(findings.find(f => f.rule === value)!).category} · {value}</option>)}</select></label></div>
    {website.error ? <ErrorState message={website.error.message} retry={website.reload} /> : audit.loading ? <LoadingState /> : audit.error ? <ErrorState message={audit.error.message} retry={audit.reload} /> : audit.data?.state === 'RUNNING' ? <p role="status">{t("סריקה מתבצעת…")}</p> : audit.data?.state === 'CANCELLED' ? <p role="status">{t("הסריקה בוטלה. לא הופק דוח מלא.")}</p> : audit.data?.state === 'FAILED' ? <ErrorState message={t("הסריקה לא הושלמה או שהדוח אינו זמין. אפשר לנסות שוב.")} retry={audit.reload} /> : !audit.data?.report ? <EmptyState icon="globe" title={t('אין עדיין דוח לפתרון ממצאים')} description={t('הפעילו סריקה בעמוד האתר ולאחר השלמתה יופיעו כאן ההמלצות.')} /> : <><p className="audit-scope">{t('מועד הבדיקה')}: {dateTime(audit.data.report.finishedAt)}</p>{audit.data.report.limited && <p className="scan-busy">{t('הכיסוי חלקי או שלא התקבל HTML לבדיקה. אין להסיק שהאתר כולו תקין.')}</p>}<div className="solutions-grid">{selected.slice((page - 1) * 20, page * 20).map((issue, index) => { const solution = remediation(issue); return <article className="panel solution-card" key={`${issue.rule}-${index}`}><header><span className={`audit-outcome ${issue.outcome}`}>{issueLabel(issue)}</span><h2>{solution.category}</h2><code>{issue.rule}</code></header><p className="evidence-label">{evidenceKind(issue)}</p><p>{solution.explanation}</p><dl><dt>{t('עמוד')}</dt><dd><bdi>{issue.page}</bdi></dd><dt>{t('מיקום')}</dt><dd><code>{issue.location}</code></dd><dt>{t('פרטים')}</dt><dd><bdi>{issue.detail}</bdi></dd><dt>{t('מה לעשות')}</dt><dd>{solution.action}</dd><dt>{t('איך לוודא שהתיקון הצליח')}</dt><dd>{solution.verify}</dd></dl></article> })}</div>{selected.length > 20 && <nav className="history-pagination" aria-label={t("דפדוף בפתרונות")}><Button disabled={page === 1} onClick={() => goPage(page - 1)}>{t("הקודם")}</Button><span role="status">{t("עמוד {0} מתוך {1}", number(page), number(lastPage))}</span><Button disabled={page === lastPage} onClick={() => goPage(page + 1)}>{t("הבא")}</Button></nav>}{selected.length === 0 && <EmptyState icon="globe" title={t('אין ממצאים במסנן שנבחר')} description={t('אפס ממצאים אינו מבטיח שכל חלקי האתר נבדקו. בדקו גם את היקף הסריקה.')} />}</>}
  </>
}
