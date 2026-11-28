import type { Issue } from './remediation'
import type { PlannedTest } from './ExplorationEvidence'

interface EvidenceStep { index:number; action:string; target:string; afterUrl:string; outcome:string; detail:string }
export interface EvidenceFinding extends Issue { evidenceStep?:number }
export interface EvidenceReport { findings:Issue[]; truncatedFindings?:number; recoveredEvidence?:number; executionPlan?:PlannedTest[]; steps?:EvidenceStep[] }

/** Recover only recorded failed observations, never guesses about unexecuted tests. Raw stored reports are unchanged. */
export function enrichReport<T extends EvidenceReport>(report:T):T & {findings:EvidenceFinding[]} {
  if(!report.truncatedFindings||!report.steps)return report
  const findings:EvidenceFinding[]=[...report.findings]
  const key=(value:Issue)=>JSON.stringify([value.outcome,value.rule,value.page,value.location,value.detail])
  const known=new Set(findings.map(key))
  let recovered=0
  const add=(value:EvidenceFinding)=>{value.detail=value.detail.slice(0,500);const identity=key(value);if(!known.has(identity)){known.add(identity);findings.push(value);recovered++}}
  const steps=new Map(report.steps.map(step=>[step.index,step]))
  for(const item of report.executionPlan??[]){
    const step=item.stepIndex===null?undefined:steps.get(item.stepIndex)
    if(item.status!=='FAIL'||step?.outcome!=='FAIL')continue
    if(item.kind==='INSPECT'&&['BROWSER_IMAGE','IMAGE_ALT','INPUT_LABEL'].includes(item.target))add({outcome:'FAIL',rule:item.target,page:item.page,location:item.selector,detail:item.observed??step.detail,evidenceStep:step.index})
    else if(item.kind==='CLICK'||item.kind==='VALIDATE')add({outcome:'FAIL',rule:item.kind==='VALIDATE'&&item.expected!=='CONTROL_VALUE_CHANGE'?'BROWSER_VALIDATION':'BROWSER_INTERACTION',page:item.page,location:item.selector,detail:`${item.expected}; observed: ${item.observed??step.detail}`,evidenceStep:step.index})
  }
  for(const step of report.steps)if(step.outcome==='FAIL')add({outcome:'FAIL',rule:'BROWSER_STEP',page:step.afterUrl,location:`${step.action} :: ${step.target}`,detail:step.detail,evidenceStep:step.index})
  return {...report,findings,recoveredEvidence:(report.recoveredEvidence??0)+recovered,truncatedFindings:Math.max(0,report.truncatedFindings-recovered)}
}
