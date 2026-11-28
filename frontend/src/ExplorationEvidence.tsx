import {CoverageInventoryView} from './CoverageInventory'
import type {CoverageInventory} from './CoverageInventory'
import { useState } from 'react'
import { Button } from './components'
import { number } from './format'
import { t } from './i18n'
import { verdictLabel, verdictTone, verdictKeys } from './assessment'
import type { Assessment, Verdict } from './assessment'
import {expectationKeys} from './scenario-types'
import type {ScenarioExpectation} from './scenario-types'
import {Link} from 'react-router'

export interface PlannedTest { id:string; kind:string; page:string; target:string; selector:string; expected:string; status:string; reason:string; observed?:string; stepIndex:number|null }
export interface ScreenEvidence { id:string; url:string; requestedUrl:string; title:string; discoveredFrom:string; screenshot:string|null; mobileScreenshot?:string|null; outcome:string; controls:number }
export interface ExplorationReport { coverageInventory?:CoverageInventory; assessment?:Assessment; engineVersion?:number; screens?:ScreenEvidence[]; executionPlan?:PlannedTest[]; unvisitedPages?:string[]; coverage?:{ discoveredControls:number;inspectedControls:number;attemptedInteractions:number;discoveredPages?:number;visitedPages?:number;plannedTests?:number;executedTests?:number;notExecuted?:number } }
const safeImage=(value:string|null|undefined)=>value&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(value)&&value.length<500000?value:null
export const outcomeLabel=(value:string)=>t(({PASS:'עבר',FAIL:'נכשל',WARN:'אזהרה',SKIP:'לא נבדק',PENDING:'ממתין',RUNNING:'סריקה מתבצעת…'} as Record<string,string>)[value]??value)
export function planObservation(value:string){
 const labels:Record<string,string>={DESTINATION_ALREADY_VISITED:'יעד הקישור נבדק ממסלול אחר; הלחיצה המסוימת הזו לא הורצה.',AUTH_REQUIRED:'נדרשת התחברות ותרחיש בדיקה מורשה.',STATE_CHANGING_ACTION:'פעולה שעשויה לשנות מידע; לא הופעלה בסריקה אנונימית.',FORM_SUBMISSION_REQUIRES_SCENARIO:'שליחת טופס דורשת נתוני בדיקה ותוצאה צפויה מוגדרת.',HIDDEN_CONTROL:'הרכיב מוסתר במצב שנבדק.',DISABLED_CONTROL:'הרכיב מושבת במצב שנבדק.',CONTROL_CHANGED:'הרכיב השתנה מאז הגילוי; לא בוצעה פעולה על רכיב אחר.',EXTERNAL_ORIGIN:'הקישור מוביל למקור חיצוני שאינו בהיקף הסריקה.',NO_DECLARED_VALIDATION:'לא זוהה אילוץ נתמך שאפשר לבדוק ללא שליחת הטופס.',TIME_BUDGET:'תקציב הזמן הסתיים לפני הבדיקה.',EXPLORATION_BUDGET:'הבדיקה לא בוצעה במסגרת תקציב הגילוי והפעולות.',CANCELLED:'הסריקה בוטלה. לא הופק דוח מלא.',FILE_INPUT_REQUIRES_SCENARIO:'בחירת קובץ דורשת תרחיש בדיקה מוגדר.',ARIA_STATE_DID_NOT_CHANGE:'מצב aria-expanded לא השתנה לאחר הלחיצה.',ARIA_STATE_CONFIRMED:'השינוי במצב aria-expanded אומת.',NAVIGATION_TARGET_CONFIRMED:'הניווט הגיע לכתובת הצפויה.',NAVIGATION_RESULT_UNVERIFIED:'תוצאת הניווט לא תאמה לכתובת הצפויה; נדרש אימות נוסף.'}
 return labels[value]?t(labels[value]):value
}
export function expectation(value:string){
  if(value.startsWith('USER_ASSERTION: ')){try{const declared=JSON.parse(value.slice(16));return `${t(expectationKeys[declared.type as ScenarioExpectation]??declared.type)} ${declared.selector??''} ${declared.value??''} · ${t('בתוך {0} אלפיות שנייה',number(declared.timeoutMs??3000))}`}catch{return value}}
  if(value.startsWith('NAVIGATION_TARGET:'))return t('יעד הניווט הצפוי: {0}',value.slice(18).trim())
  if(value.startsWith('PAGE_VISIBLE:'))return t('תוכן העמוד יוצג בכתובת: {0}',value.slice(13).trim())
  const labels:Record<string,string>={CONTROL_VALUE_CHANGE:'שינוי ערך הרכיב יאומת לאחר בחירה או הפעלה.',IMAGE_LOADS:'התמונה המוצגת תיטען עם ממדים תקינים.',ACCESSIBLE_NAME:'לרכיב המוצג יהיה שם נגיש.',ARIA_TOGGLE:'מצב aria-expanded יתחלף לאחר הפעלת הרכיב.',TAB_SELECTED:'הלשונית תסומן כנבחרת לאחר ההפעלה.',OBSERVABLE_UI_EFFECT:'ייבדק שינוי נראה; משמעות עסקית דורשת תרחיש מוגדר.',DECLARED_INPUT_CONSTRAINTS:'ייבדקו אילוצי שדה שהוצהרו בדפדפן.',NO_HORIZONTAL_OVERFLOW:'לא תהיה גלילה אופקית ברוחב 390 פיקסלים.'}
  const constraints:Record<string,string>={REQUIRED_EMPTY:'שדה חובה ריק יידחה באימות הדפדפן.',EMAIL_INVALID:'כתובת דואר במבנה שגוי תידחה.',URL_INVALID:'כתובת במבנה שגוי תידחה.',NUMBER_BELOW_MIN:'מספר נמוך מהמינימום המוצהר יידחה.'}
  return labels[value]?t(labels[value]):value.split(' + ').map(code=>constraints[code]?t(constraints[code]):code).join(' · ')
}
export function ExplorationEvidence({report,websiteId}:{report:ExplorationReport;websiteId?:number}){
  const [filter,setFilter]=useState('ALL'),[page,setPage]=useState(0)
  if(!report.executionPlan||!report.screens)return null
  const status=(item:PlannedTest)=>report.assessment?.planVerdicts[item.id]??item.status
  const rows=report.executionPlan.filter(item=>filter==='ALL'||status(item)===filter)
  const current=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1))
  return <section className="exploration-evidence"><h3>{t('מפת מערכת ותוכנית בדיקה')}</h3><p>{t('מסכים שנבדקו: {0}; בדיקות מתוכננות: {1}; בדיקות שבוצעו: {2}',number(report.screens.length),number(report.executionPlan.length),number(report.executionPlan.filter(item=>item.stepIndex!==null).length))}</p>
    <p className="scan-busy">{t('תוצאות מאומתות מתייחסות לציפייה הרשומה בלבד. שינוי בממשק אינו הוכחה לתקינות תהליך עסקי שלם.')}</p>
    <CoverageInventoryView inventory={report.coverageInventory} reasonLabel={planObservation}/><div className="screen-evidence-grid">{report.screens.map(screen=><details className="screen-evidence-card" key={screen.id}><summary>{screen.title||screen.requestedUrl||screen.url} · {t('פתיחת אתר')}: {outcomeLabel(screen.outcome)}</summary><p><bdi>{screen.requestedUrl||screen.url}</bdi></p><p>{t('התגלה מתוך: {0}',screen.discoveredFrom)}</p>{safeImage(screen.screenshot)?<img src={safeImage(screen.screenshot)!} alt={t('צילום המסך שנבדק')} loading="lazy"/>:<p>{t('לא נשמר צילום למסך זה.')}</p>}{safeImage(screen.mobileScreenshot)&&<details><summary>{t('תצוגת נייד')}</summary><img src={safeImage(screen.mobileScreenshot)!} alt={t('תצוגת נייד')} loading="lazy"/></details>}</details>)}</div>
    <label className="audit-filter">{t('סינון תוכנית הבדיקה')}<select value={filter} onChange={event=>{setFilter(event.target.value);setPage(0)}}><option value="ALL">{t('כל הממצאים')}</option>{(report.assessment?Object.keys(verdictKeys):['PASS','FAIL','WARN','SKIP']).map(value=><option key={value} value={value}>{report.assessment?verdictLabel(value as Verdict):outcomeLabel(value)}</option>)}</select></label>
    <div className="table-scroll" tabIndex={0}><table className="test-plan-table"><thead><tr>{['פעולה','עמוד','מיקום','תוצאה צפויה','תוצאה בפועל','תוצאה'].map(key=><th key={key}>{t(key)}</th>)}</tr></thead><tbody>{rows.slice(current*20,(current+1)*20).map(item=><tr key={item.id}><td>{item.kind} · {item.target}{websiteId && ['CLICK','FIELD','VALIDATE','NAVIGATE'].includes(item.kind) && <Link className="solution-link" to={`/websites/${websiteId}/scenarios?selector=${encodeURIComponent(item.selector)}&path=${encodeURIComponent((()=>{try{const url=new URL(item.page);return url.pathname+url.search+url.hash}catch{return '/'}})())}&action=${['FIELD','VALIDATE'].includes(item.kind)?'FILL':'CLICK'}`}>{t('יצירת תרחיש מהשלב')}</Link>}</td><td><bdi>{item.page}</bdi></td><td><code>{item.selector}</code></td><td>{expectation(item.expected)}</td><td><bdi>{planObservation(item.observed||item.reason)}</bdi>{item.stepIndex!==null&&<button type="button" className="text-link" onClick={event=>{const evidence=event.currentTarget.closest('dialog')?.querySelector<HTMLDetailsElement>(`[data-step="${item.stepIndex}"]`);if(evidence){evidence.open=true;evidence.scrollIntoView({block:'center',behavior:'smooth'})}}}>{t('ראיה בשלב {0}',number(item.stepIndex))}</button>}</td><td><span className={`audit-outcome ${report.assessment?verdictTone(status(item) as Verdict):item.status}`}>{report.assessment?verdictLabel(status(item) as Verdict):outcomeLabel(item.status)}</span></td></tr>)}</tbody></table></div>
    {rows.length>20&&<nav className="history-pagination"><Button disabled={current===0} onClick={()=>setPage(current-1)}>{t('הקודם')}</Button><span>{t('עמוד {0} מתוך {1}',number(current+1),number(Math.ceil(rows.length/20)))}</span><Button disabled={(current+1)*20>=rows.length} onClick={()=>setPage(current+1)}>{t('הבא')}</Button></nav>}
    {!!report.unvisitedPages?.length&&<details><summary>{t('מסכים שהתגלו ולא נבדקו')}</summary>{report.unvisitedPages.map(url=><p key={url}><bdi>{url}</bdi></p>)}</details>}
  </section>
}
