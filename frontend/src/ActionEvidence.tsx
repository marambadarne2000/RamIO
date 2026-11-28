import {StepEvidence,stepEvidenceHtml} from './StepEvidence'
import type {StepEvidenceData,GuidanceReport} from './StepEvidence'
import {t} from './i18n'
export interface ActionEvidenceData extends StepEvidenceData {
 pendingRequests?:number;executionState?:string;assertionOutcome?:string;assertionDetail?:string;diagnosticsTruncated?:boolean;
 diagnostics?:{outcome:string;rule:string;url:string;location:string;detail:string;observedAt:string;attribution:string}[]
}
const message='הבדיקה הושלמה עם תוצאה צפויה, אך נצפו שגיאות במהלך השלב.'
const caveat='האירועים נצפו במהלך השלב; סמיכות בזמן אינה מוכיחה שהפעולה גרמה להם.'
function rows(step:ActionEvidenceData){return step.diagnostics??[]}
export function ActionEvidence({step,report}:{step:ActionEvidenceData;report?:GuidanceReport}){
 if(!step.executionState)return <StepEvidence step={step} report={report}/>
 return <section className="action-evidence"><StepEvidence step={step} report={report}/><p>{t(step.executionState==='COMPLETED'?'הפעולה בוצעה.':'ביצוע הפעולה לא הושלם.')}</p>{rows(step).length>0&&<>{step.assertionOutcome==='PASS'&&<p className="scan-busy">{t(message)}</p>}<p>{t(caveat)}</p><ul>{rows(step).map((event,index)=><li key={index}><b>{event.rule}</b> · <bdi>{event.url}</bdi><p><code>{event.location}</code></p><p>{event.detail}</p><p>{event.observedAt}</p></li>)}</ul></>}{!!step.pendingRequests&&<p className="scan-busy">{t('בקשות רשת עדיין לא הסתיימו בסגירת השלב; התוצאה חלקית.')} ({step.pendingRequests})</p>}{step.diagnosticsTruncated&&<p className="form-error">{t('רשימת האירועים בשלב הוגבלה; יש לעיין גם ביומן הסריקה.')}</p>}</section>
}
export function actionEvidenceHtml(step:ActionEvidenceData,report?:GuidanceReport){
 const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
 if(!step.executionState)return stepEvidenceHtml(step,report)
 return `<section>${stepEvidenceHtml(step,report)}<p>${esc(t(step.executionState==='COMPLETED'?'הפעולה בוצעה.':'ביצוע הפעולה לא הושלם.'))}</p>${rows(step).length?`<p>${esc(t(step.assertionOutcome==='PASS'?message:caveat))}</p><p>${esc(t(caveat))}</p><ul>${rows(step).map(event=>`<li>${esc(event.rule)} · ${esc(event.url)}<p>${esc(event.location)}</p><p>${esc(event.detail)}</p><p>${esc(event.observedAt)}</p></li>`).join('')}</ul>`:''}${step.pendingRequests?`<p>${esc(t('בקשות רשת עדיין לא הסתיימו בסגירת השלב; התוצאה חלקית.'))} (${step.pendingRequests})</p>`:''}${step.diagnosticsTruncated?`<p>${esc(t('רשימת האירועים בשלב הוגבלה; יש לעיין גם ביומן הסריקה.'))}</p>`:''}</section>`
}
