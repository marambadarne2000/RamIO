import type { Issue } from './remediation'
import { t } from './i18n'
export type Verdict='DEFECT'|'WARNING'|'AUTH_REQUIRED'|'ACCESS_LIMITED'|'NOT_CHECKED'|'SCANNER_ERROR'|'PASS'
export interface AssessedIssue {id:string;category:Verdict;rule:string;page:string;location:string;detail:string;occurrences:number;pages:string[];locations:string[];stepIndexes:number[]}
export interface Assessment {version:number;summary:Record<Verdict,number>;issues:AssessedIssue[];stepVerdicts:Record<string,Verdict>;planVerdicts:Record<string,Verdict>;scopeStatus:string;siteHealthVerified:boolean}
export const verdictKeys:Record<Verdict,string>={DEFECT:'תקלה מאומתת',WARNING:'אזהרה לבדיקה',AUTH_REQUIRED:'נדרשת התחברות',ACCESS_LIMITED:'גישה מוגבלת',NOT_CHECKED:'לא נבדק',SCANNER_ERROR:'כשל בתהליך הבדיקה',PASS:'עבר לפי הציפייה'}
export const verdictLabel=(value:Verdict)=>t(verdictKeys[value])
export const verdictTone=(value:Verdict)=>value==='DEFECT'?'FAIL':value==='PASS'?'PASS':value==='NOT_CHECKED'?'SKIP':'WARN'
export const auditActionKeys:Record<string,string>={FILL:'הקלדת ערך',ASSERT:'בדיקת ציפייה בלבד',NAVIGATE:'ניווט באמצעות קישור',PREPARE:'הכנת מצב הניווט',INSPECT:'בדיקת רכיב מוצג',VALIDATE:'בדיקת אילוצי שדה',RESET:'חזרה לעמוד הראשי',OPEN:'פתיחת אתר',REFRESH:'רענון עמוד',CLICK:'לחיצה',MOBILE:'תצוגת נייד'}
export function assessedIssues(assessment:Assessment):(Issue&{id:string;classification:Verdict;occurrences:number;pages:string[];locations:string[];stepIndexes:number[]})[]{return assessment.issues.map(issue=>({...issue,outcome:verdictTone(issue.category),classification:issue.category}))}
export const issueLabel=(issue:Issue)=>issue.classification?verdictLabel(issue.classification as Verdict):t(issue.outcome==='FAIL'?'נכשל':issue.outcome==='WARN'?'אזהרה':issue.outcome==='PASS'?'עבר':'לא נבדק')
