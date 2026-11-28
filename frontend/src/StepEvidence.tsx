import {t} from './i18n'
import {remediation} from './remediation'
import type {Issue} from './remediation'
import {verdictTone} from './assessment'
import type {Verdict} from './assessment'
import {expectation,planObservation} from './ExplorationEvidence'
export interface ScreenshotEvidence {status:string;reason?:string|null;scope?:string;selector?:string;fallbackReason?:string|null}
export interface StepEvidenceData {
 index?:number;action?:string;target?:string;selector?:string;expected?:string;observed?:string;detail?:string;outcome?:string;
 beforeUrl?:string;afterUrl?:string;startedAt?:string;finishedAt?:string;assertionDetail?:string;
 screenshot?:string|null;beforeScreenshot?:string|null;screenshotEvidence?:{before:ScreenshotEvidence;after:ScreenshotEvidence};
 diagnostics?:{rule:string;url:string;location:string;detail:string;outcome:string}[]
}
export interface GuidanceReport {assessment?:{issues:(Omit<Issue,'outcome'>&{category:Verdict;stepIndexes:number[]})[];stepVerdicts:Record<string,string>};executionPlan?:{stepIndex:number|null;kind:string}[]}
const reasonKeys:Record<string,string>={INITIAL_PAGE_NOT_OPENED:'לפני פתיחת האתר אין עמוד נבדק לצילום.',IMAGE_SIZE_LIMIT:'הצילום חרג ממגבלת הגודל לתמונה.',TIMELINE_IMAGE_BUDGET:'מכסת תמונות תהליך הבדיקה הסתיימה.',REPORT_SIZE_BUDGET:'הצילום הוסר כדי לשמור את הדוח במסגרת מגבלת הגודל.',CAPTURE_FAILED:'הדפדפן לא הצליח לשמור צילום בשלב הזה.'}
const missing='לא תועד בדוח המקורי.'
function facts(step:StepEvidenceData){
 const duration=step.startedAt&&step.finishedAt?Date.parse(step.finishedAt)-Date.parse(step.startedAt):NaN
 return [['פעולה מתועדת',step.target||t(missing)],['עמוד הבדיקה',step.beforeUrl&&step.beforeUrl!=='about:blank'?step.beforeUrl:step.afterUrl||t(missing)],['מיקום',step.selector===undefined?t(missing):step.selector||t('לא הוגדר בורר רכיב; הבדיקה מתייחסת לעמוד.')],['תוצאה צפויה',step.expected===undefined?t(missing):step.expected?expectation(step.expected):t('לא הוגדרה ציפייה מפורשת בשלב זה.')],['תוצאה בפועל',planObservation(step.assertionDetail||step.observed||step.detail||t(missing))],['משך השלב',Number.isFinite(duration)&&duration>=0?t('{0} אלפיות שנייה',duration):t(missing)]]
}
function screenshotNote(step:StepEvidenceData,side:'before'|'after'){
 const image=side==='before'?step.beforeScreenshot:step.screenshot,meta=step.screenshotEvidence?.[side]
 const saved=!!image&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(image)&&image.length<500000
 if(saved)return t('צילום נשמר.')+(meta?.scope==='element-context'?' '+t('צילום ממוקד ברכיב: {0}',meta.selector||t(missing)):meta?.scope==='viewport'?' '+t('צילום אזור התצוגה של העמוד.'):'')+(meta?.fallbackReason==='ELEMENT_CONTEXT_UNAVAILABLE'?' '+t('צילום עמוד נשמר במקום צילום ממוקד; לא ניתן היה למקד את הרכיב.'):'')
 return meta?.reason&&reasonKeys[meta.reason]?t(reasonKeys[meta.reason]):t('צילום אינו זמין; סיבת ההיעדר לא תועדה בדוח המקורי.')
}
function guidance(step:StepEvidenceData,report?:GuidanceReport){
 const sources:Issue[]=(report?.assessment?.issues??[]).filter(item=>item.stepIndexes.includes(step.index??-1)).map(item=>({...item,outcome:verdictTone(item.category),classification:item.category}))
 if(!sources.length)for(const event of step.diagnostics??[])sources.push({outcome:event.outcome,rule:event.rule,page:event.url,location:event.location,detail:event.detail})
 const kind=report?.executionPlan?.find(item=>item.stepIndex===step.index)?.kind??''
 if(!sources.length&&step.outcome&&step.outcome!=='PASS')sources.push({outcome:step.outcome,rule:({SCENARIO:'SCENARIO_ASSERTION',VALIDATE:'BROWSER_VALIDATION',CLICK:'BROWSER_INTERACTION',NAVIGATE:'BROWSER_INTERACTION',MOBILE:'BROWSER_LAYOUT'} as Record<string,string>)[kind]??'BROWSER_STEP',page:step.afterUrl??'',location:step.selector??'',detail:step.detail??'',classification:report?.assessment?.stepVerdicts[String(step.index)]??(step.detail?.startsWith('INCONCLUSIVE')?'SCANNER_ERROR':step.outcome==='SKIP'?'NOT_CHECKED':undefined)})
 const advice=sources.map(remediation)
 if([step.screenshotEvidence?.before,step.screenshotEvidence?.after].some(image=>image?.status==='UNAVAILABLE'))advice.push({category:t('ראיות צילום חסרות'),explanation:t('חסר בצילום הוא מגבלת תיעוד ואינו מוכיח שהפעולה באתר נכשלה.'),action:t('הריצו תרחיש ממוקד לאותו עמוד ורכיב. בדקו את סיבת ההיעדר הרשומה לפני שינוי קוד האתר.'),verify:t('אמתו שבדוח החדש נשמרו הצילומים הנדרשים ושאפשר לשייך אותם לאותה פעולה וציפייה.')})
 const seen=new Set<string>();return advice.filter(item=>{const key=item.action+'\n'+item.verify;if(seen.has(key))return false;seen.add(key);return true})
}
export function StepEvidence({step,report}:{step:StepEvidenceData;report?:GuidanceReport}){
 const advice=guidance(step,report)
 return <section className="step-evidence"><dl>{facts(step).map(([label,value])=><div key={label}><dt><b>{t(label)}</b></dt><dd><bdi>{value}</bdi></dd></div>)}</dl><p><b>{t('צילום לפני הפעולה')}</b>: {screenshotNote(step,'before')}</p><p><b>{t('צילום אחרי הפעולה')}</b>: {screenshotNote(step,'after')}</p>{advice.map((item,index)=><details className="step-guidance" key={index}><summary>{t('הנחיות לפי ראיות השלב')} · {item.category}</summary><p>{item.explanation}</p><h4>{t('מה לעשות')}</h4><p>{item.action}</p><h4>{t('איך לוודא שהתיקון הצליח')}</h4><p>{item.verify}</p></details>)}</section>
}
export function stepEvidenceHtml(step:StepEvidenceData,report?:GuidanceReport){
 const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
 return `<section><dl>${facts(step).map(([label,value])=>`<dt><b>${esc(t(label))}</b></dt><dd>${esc(value)}</dd>`).join('')}</dl><p><b>${esc(t('צילום לפני הפעולה'))}</b>: ${esc(screenshotNote(step,'before'))}</p><p><b>${esc(t('צילום אחרי הפעולה'))}</b>: ${esc(screenshotNote(step,'after'))}</p>${guidance(step,report).map(item=>`<article><h4>${esc(t('הנחיות לפי ראיות השלב'))} · ${esc(item.category)}</h4><p>${esc(item.explanation)}</p><h4>${esc(t('מה לעשות'))}</h4><p>${esc(item.action)}</p><h4>${esc(t('איך לוודא שהתיקון הצליח'))}</h4><p>${esc(item.verify)}</p></article>`).join('')}</section>`
}
