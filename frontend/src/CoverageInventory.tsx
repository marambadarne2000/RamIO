import {useState} from 'react'
import {t} from './i18n'
import {Button} from './components'
export interface CoverageInventory {
 version:number;scope:string;wholeSystemVerified:boolean;limits:string[];
 summary:{pagesDiscovered:number;pagesVisited:number;pagesNotChecked:number;elementsDiscovered:number;elementsAttempted:number;elementsNotChecked:number;formsDiscovered:number};
 pages:{url:string;discoveredFrom:string;status:string;reason:string;screenId?:string}[];
 elements:{page:string;selector:string;type:string;name:string;status:string;reasons:string[];planIds:string[];stepIndexes:number[];href?:string|null;method?:string|null;action?:string|null}[];
}
const reasonKeys:Record<string,string>={DISCOVERY_ONLY:'התגלה בלבד; לא בוצעה בדיקה של הרכיב.',DOM_INVENTORY_LIMIT:'מספר רכיבי העמוד חרג ממכסת המיפוי.',ELEMENT_INVENTORY_LIMIT:'מספר הרכיבים באתר חרג ממכסת המיפוי.',PAGE_INVENTORY_LIMIT:'מספר הכתובות חרג ממכסת המיפוי.',NON_PAGE_RESOURCE:'קובץ משאב; אינו עמוד לבדיקה.',UNSUPPORTED_PROTOCOL:'סוג הקישור אינו נתמך בסריקת עמודים.',NAVIGATION_TARGET_NOT_REACHED:'הניווט לא הגיע לעמוד המבוקש.',PAGE_OPEN_UNVERIFIED:'פתיחת העמוד לא אומתה.'}
export const inventoryReason=(value:string,fallback:(value:string)=>string)=>reasonKeys[value]?t(reasonKeys[value]):fallback(value)
const label=(value:string)=>t(({VISITED:'ביקור אומת',ATTEMPTED:'בוצע ניסיון בדיקה',NOT_CHECKED:'לא נבדק',FORM:'טופס',LINK:'קישור',FIELD:'שדה',CONTROL:'רכיב'} as Record<string,string>)[value]??value)
export function CoverageInventoryView({inventory,reasonLabel}:{inventory?:CoverageInventory;reasonLabel:(value:string)=>string}){
 const [kind,setKind]=useState('PAGES'),[onlyMissing,setOnlyMissing]=useState(false),[index,setIndex]=useState(0)
 if(!inventory)return <p className="scan-busy">{t('מפת כיסוי מפורטת זמינה בסריקות חדשות בלבד.')}</p>
 const rows=kind==='PAGES'?inventory.pages.filter(row=>!onlyMissing||row.status!=='VISITED'):inventory.elements.filter(row=>(kind==='ALL'||row.type===kind)&&(!onlyMissing||row.status==='NOT_CHECKED'))
 const current=Math.min(index,Math.max(0,Math.ceil(rows.length/25)-1))
 return <details className="panel"><summary>{t('מפת גילוי וכיסוי')} · {inventory.summary.pagesDiscovered} / {inventory.summary.elementsDiscovered}</summary>
 <p>{t('עמודים שהתגלו: {0}; ביקורים מאומתים: {1}; רכיבים שהתגלו: {2}; רכיבים שנוסו: {3}; טפסים: {4}',inventory.summary.pagesDiscovered,inventory.summary.pagesVisited,inventory.summary.elementsDiscovered,inventory.summary.elementsAttempted,inventory.summary.formsDiscovered)}</p>
 <p className="scan-busy">{t('הכיסוי מתייחס למה שהתגלה בלבד. ניסיון בדיקה אינו הוכחה שהרכיב תקין.')}</p>
 {inventory.limits.map(limit=><p className="form-error" key={limit}>{inventoryReason(limit,reasonLabel)}</p>)}
 <label>{t('סוג רכיב')}<select aria-label={t('סוג רכיב')} value={kind} onChange={e=>{setKind(e.target.value);setIndex(0)}}>{['PAGES','ALL','FORM','LINK','FIELD','CONTROL'].map(value=><option key={value} value={value}>{value==='PAGES'?t('עמודים'):value==='ALL'?t('כל הרכיבים'):label(value)}</option>)}</select></label>
 <label><input type="checkbox" checked={onlyMissing} onChange={e=>{setOnlyMissing(e.target.checked);setIndex(0)}}/>{t('הצגת פערי כיסוי בלבד')}</label>
 <div className="table-scroll" tabIndex={0}><table className="test-plan-table"><thead><tr>{['סוג רכיב','עמוד','מיקום','תוצאה','תוצאה בפועל'].map(key=><th key={key}>{t(key)}</th>)}</tr></thead><tbody>{rows.slice(current*25,current*25+25).map((row,i)=><tr key={i}><td>{'type' in row?label(row.type):t('עמודים')}</td><td><bdi>{'page' in row?row.page:row.url}</bdi></td><td>{'selector' in row?<><code>{row.selector}</code><p>{row.name}</p>{row.action&&<p><bdi>{row.method} {row.action}</bdi></p>}</>:<bdi>{row.discoveredFrom}</bdi>}</td><td>{label(row.status)}</td><td>{('reasons' in row?row.reasons:[row.reason]).filter(Boolean).map((reason,n)=><p key={n}>{inventoryReason(reason,reasonLabel)}</p>)}{'stepIndexes' in row&&row.stepIndexes.map(step=><p key={step}>{t('ראיה בשלב {0}',step)}</p>)}</td></tr>)}</tbody></table></div>
 <div className="range-toolbar"><Button disabled={current===0} onClick={()=>setIndex(current-1)}>{t('הקודם')}</Button><span>{current+1} / {Math.max(1,Math.ceil(rows.length/25))} · {rows.length}</span><Button disabled={(current+1)*25>=rows.length} onClick={()=>setIndex(current+1)}>{t('הבא')}</Button></div></details>
}
export function coverageInventoryHtml(inventory:CoverageInventory|undefined,reasonLabel:(value:string)=>string){
 const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
 if(!inventory)return `<p>${esc(t('מפת כיסוי מפורטת זמינה בסריקות חדשות בלבד.'))}</p>`
 const rows=[...inventory.pages.map(row=>[t('עמודים'),row.url,row.discoveredFrom,label(row.status),inventoryReason(row.reason,reasonLabel)]),...inventory.elements.map(row=>[label(row.type),row.page,row.selector+' '+row.name,label(row.status),row.reasons.map(reason=>inventoryReason(reason,reasonLabel)).join(' · ')])]
 return `<section><h2>${esc(t('מפת גילוי וכיסוי'))}</h2><p>${esc(t('הכיסוי מתייחס למה שהתגלה בלבד. ניסיון בדיקה אינו הוכחה שהרכיב תקין.'))}</p>${inventory.limits.map(limit=>`<p>${esc(inventoryReason(limit,reasonLabel))}</p>`).join('')}<div class="report-table"><table><thead><tr>${['סוג רכיב','עמוד','מיקום','תוצאה','תוצאה בפועל'].map(key=>`<th>${esc(t(key))}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(value=>`<td>${esc(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`
}
