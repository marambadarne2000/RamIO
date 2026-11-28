import { AssessmentSummary } from './AssessmentView'
import type { Assessment } from './assessment'
import { useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Activity, AlertTriangle, FileCheck, Clock } from 'lucide-react'
import { AuditControls } from './AuditControls'
import { useResource } from './api'
import { Button, EmptyState, ErrorState, LoadingState, MetricCard, PageHeading } from './components'
import { dateTime, number } from './format'
import { getLanguage, t } from './i18n'
import type { Website } from './types'

interface Entry { id: number; state: string; mode: string; startedAt: string; finishedAt: string | null; passed: number | null; failed: number | null; warnings: number | null; skipped: number | null; limited: boolean | null; assessment?:Assessment; scenarioName?:string; scenarioVersion?:string }
interface Scan { id: number; state: string; report?: { passed: number; failed: number; warnings: number; skipped: number; limited: boolean; assessment?:Assessment; scenarioName?:string; scenarioVersion?:string } }
interface Comparison { hasBaseline: boolean; baselineId?: number; newlyObserved?: number; stillObserved?: number; notObserved?: number; scope?:string }
export function DiagnosticsPage() {
  const { id }=useParams()
  const valid=!!id&&/^[1-9]\d{0,17}$/.test(id)
  const [params,setParams]=useSearchParams()
  const mode=params.get('mode')==='static'?'STATIC':'BROWSER'
  const site=useResource<Website>(valid?`/api/websites/${id}`:null,true)
  const history=useResource<Entry[]>(valid?`/api/websites/${id}/audit/history?mode=${mode}`:null,true)
  const requested=Number(params.get('scan'))
  const selected=history.data?.find(entry=>entry.id===requested)??history.data?.[0]
  const scan=useResource<Scan>(selected?`/api/websites/${id}/audit/reports/${selected.id}`:null,true)
  const comparison=useResource<Comparison>(selected?.state==='COMPLETED'?`/api/websites/${id}/audit/reports/${selected.id}/comparison`:null,true)
  const language=getLanguage()
  useEffect(()=>{document.title=`${t('דשבורד אבחון')} · RamI/O`},[language])
  useEffect(()=>{const timer=window.setInterval(()=>{if(!document.hidden){history.reload();site.reload();if(selected?.state === "RUNNING")scan.reload()}},10000);return()=>clearInterval(timer)},[history.reload,site.reload,scan.reload,selected?.state])
  const choose=(scanId:number)=>setParams({mode:mode.toLowerCase(),scan:String(scanId)})
  if(!valid)return <ErrorState message={t('האתר המבוקש לא נמצא.')} retry={()=>window.location.assign('/websites')}/>
  const report=scan.data?.report
  return <><Link className="back-link" to={`/websites/${id}`}>{t('חזרה לסריקות')}</Link><PageHeading eyebrow={site.data?.name??'RamI/O'} title={t('דשבורד אבחון')} description={t('תקלות, ראיות והיסטוריית סריקות של המערכת הנבחרת. הנתונים מתעדכנים כל 10 שניות כשהעמוד גלוי.')}>{site.data && <Link className="button button-secondary" to={`/websites/${id}/scenarios`}>{t("תרחישי בדיקה")}</Link>}{site.data && <Link className="button button-secondary" to={`/websites/${id}/requirements`}>{t('דרישות לקוח')}</Link>}{site.data && <Link className="button button-secondary" to={`/websites/${id}/reviews`}>{t('ניתוח קוד ודרישות')}</Link>}{site.data && <a className="button button-secondary" href={site.data.url} target="_blank" rel="noopener noreferrer">{t("פתיחת האתר")}</a>}<Button onClick={()=>{history.reload();site.reload();scan.reload();comparison.reload()}}>{t('רענון נתונים')}</Button></PageHeading>
    <div className="solution-toolbar"><label>{t('סוג בדיקה')}<select value={mode} onChange={e=>setParams({mode:e.target.value.toLowerCase()})}><option value="BROWSER">{t('בדיקת תפקוד בדפדפן')}</option><option value="STATIC">{t('סריקה מפורטת')}</option></select></label><label>{t('בחירת סריקה')}<select value={selected?.id??''} onChange={e=>choose(Number(e.target.value))}><option value="" disabled>{t('בחירת סריקה')}</option>{history.data?.map(entry=><option key={entry.id} value={entry.id}>#{entry.id} · {dateTime(entry.startedAt)}{entry.scenarioName?` · ${entry.scenarioName} (v${entry.scenarioVersion})`:''} · {t(entry.state==='COMPLETED'?'הושלם':entry.state==='CANCELLED'?'בוטל':entry.state==='FAILED'?'סריקה לא הושלמה':'סריקה מתבצעת…')}</option>)}</select></label></div>
    {params.has('scan')&&selected?.id!==requested&&<p className="scan-busy">{t('הסריקה שבקישור אינה בהיסטוריה הזמינה. מוצגת הסריקה האחרונה.')}</p>}
    {site.error?<ErrorState message={site.error.message} retry={site.reload}/>:history.error?<ErrorState message={history.error.message} retry={history.reload}/>:history.loading&&!history.data?<LoadingState/>:!selected?<EmptyState icon="globe" title={t('אין עדיין דוח לפתרון ממצאים')} description={t('הפעילו סריקה בעמוד האתר ולאחר השלמתה יופיעו כאן ההמלצות.')}/>:<>
      {scan.error?<ErrorState message={scan.error.message} retry={scan.reload}/>:report?.assessment?<AssessmentSummary assessment={report.assessment}/>:<section className="metric-grid" aria-label={t('מדדי סיכום')}><MetricCard label={t('נכשל')} value={report?number(report.failed):'—'} detail={t('ממצאים שנכשלו בסריקה שנבחרה')} icon={<AlertTriangle size={19}/>}/><MetricCard label={t('אזהרות')} value={report?number(report.warnings):'—'} detail={t('דורש אימות נוסף')} icon={<Activity size={19}/>}/><MetricCard label={t('לא נבדק')} value={report?number(report.skipped):'—'} detail={t('מגבלות כיסוי ופעולות שלא בוצעו')} icon={<Clock size={19}/>}/><MetricCard label={t('עבר')} value={report?number(report.passed):'—'} detail={t('בדיקות שעברו בהיקף שנבדק')} icon={<FileCheck size={19}/>}/></section>}
      {report?.limited&&<p className="scan-busy">{t('הכיסוי חלקי או שלא התקבל HTML לבדיקה. אין להסיק שהאתר כולו תקין.')}</p>}
      {comparison.error?<ErrorState message={comparison.error.message} retry={comparison.reload}/>:comparison.data?.hasBaseline?<section className="panel diagnosis-comparison"><h2>{t(comparison.data.scope==='CONFIRMED_DEFECTS'?'השוואת תקלות מאומתות':'שינויים מול הסריקה הקודמת')}</h2><p>{t('נצפו לראשונה: {0}; נצפו שוב: {1}; לא נצפו בסריקה הזו: {2}',number(comparison.data.newlyObserved),number(comparison.data.stillObserved),number(comparison.data.notObserved))}</p><p>{t('ממצא שלא נצפה שוב אינו הוכחה לתיקון; היקף הסריקה והתוכן עשויים להשתנות.')}</p><Button onClick={()=>choose(comparison.data!.baselineId!)}>{t('פתיחת סריקת ההשוואה')}</Button></section>:selected.state==='COMPLETED'&&!comparison.loading&&<p className="audit-scope">{t('אין עדיין סריקה קודמת מאותו סוג להשוואה.')}</p>}
      <section className="audit-workspace diagnostics-report"><AuditControls key={`${id}-${selected.id}`} id={Number(id)} browser={mode==='BROWSER'} reportId={selected.id}/></section>

    </>}
    <section className="panel diagnosis-history"><h2>{t('היסטוריית סריקות')}</h2><p>{t('נשמרים עד 20 דוחות לכל אתר. כל דוח מציג את הראיות שנשמרו בזמן הסריקה.')}</p><div className="table-scroll" tabIndex={0}><table><thead><tr>{['מועד','תוצאה','נכשל','אזהרות','לא נבדק','פרטים'].map(key=><th key={key}>{t(key)}</th>)}</tr></thead><tbody>{history.data?.map(entry=><tr key={entry.id} aria-current={entry.id===selected?.id?'true':undefined}><td>#{entry.id} · {dateTime(entry.startedAt)}</td><td>{t(entry.state==='COMPLETED'?'הושלם':entry.state==='CANCELLED'?'בוטל':entry.state==='FAILED'?'סריקה לא הושלמה':'סריקה מתבצעת…')}</td><td>{number(entry.assessment?.summary.DEFECT??entry.failed)}</td><td>{number(entry.assessment?.summary.WARNING??entry.warnings)}</td><td>{number(entry.assessment?.summary.NOT_CHECKED??entry.skipped)}</td><td><Button onClick={()=>choose(entry.id)}>{t('פתיחת דוח')}</Button></td></tr>)}</tbody></table></div></section>
  </>
}
