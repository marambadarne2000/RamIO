import {t} from './i18n'
import {number} from './format'
import type {ScenarioSnapshot} from './scenario-types'
import type {Assessment} from './assessment'
export function RequirementEvidence({snapshot,assessment}:{snapshot?:ScenarioSnapshot;assessment?:Assessment}){
 if(!snapshot?.requirements?.length)return null
 return <section className="requirement-evidence"><h2>{t('דרישות שנכללו בהרצה')}</h2><p>{t('עותק הדרישות בזמן ההרצה. התוצאה מתייחסת רק לשלבי הקבלה המקושרים.')}</p>{snapshot.requirements.map(item=>{const verdicts=item.stepNumbers.map(n=>assessment?.planVerdicts?.[`scenario-${n}`]??'NOT_CHECKED'),status=verdicts.includes('DEFECT')?'הקריטריונים נכשלו':verdicts.every(v=>v==='PASS')?'הקריטריונים עברו':'ממתין לבדיקה';return <article className="panel requirement-card" key={item.id}><h3>#{item.id} {item.title} · {t('גרסה {0}',number(item.version))}</h3><p className="requirement-text">{item.description}</p><p>{t(status)}</p><p>{t('שלבי קבלה')}: {item.stepNumbers.map(number).join(', ')}</p></article>})}</section>
}
