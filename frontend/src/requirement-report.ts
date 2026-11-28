import type {AuditReport} from './AuditControls'
import {t} from './i18n'
import {number} from './format'
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
export function requirementReport(report:AuditReport){
 const requirements=report.scenarioSnapshot?.requirements;if(!requirements?.length)return ''
 return `<section><h2>${esc(t('דרישות שנכללו בהרצה'))}</h2><p>${esc(t('עותק הדרישות בזמן ההרצה. התוצאה מתייחסת רק לשלבי הקבלה המקושרים.'))}</p>${requirements.map(item=>{const verdicts=item.stepNumbers.map(n=>report.assessment?.planVerdicts?.[`scenario-${n}`]??'NOT_CHECKED'),status=verdicts.includes('DEFECT')?'הקריטריונים נכשלו':verdicts.every(v=>v==='PASS')?'הקריטריונים עברו':'ממתין לבדיקה';return `<article><h3>#${item.id} ${esc(item.title)} · ${esc(t('גרסה {0}',number(item.version)))}</h3><p>${esc(item.description)}</p><p>${esc(t(status))}</p><p>${esc(t('שלבי קבלה'))}: ${item.stepNumbers.map(n=>{const step=report.executionPlan?.find(plan=>plan.id===`scenario-${n}`)?.stepIndex;return step?`<a href="#step-${step}">${number(n)}</a>`:number(n)}).join(', ')}</p></article>`}).join('')}</section>`
}
