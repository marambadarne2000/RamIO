/** Temporal evidence, not a claim that a click caused an error. */
export function createActionObservations(){
 let active=null
 return {
  current:()=>active,
  start(){active={events:[],keys:new Set(),truncated:false,pending:0,requests:0};return active},
  requestStarted(scope){if(scope&&scope===active){scope.pending++;scope.requests++}},
  requestFinished(scope){if(scope)scope.pending=Math.max(0,scope.pending-1)},
  record(scope,outcome,rule,url,location,detail){
   if(!scope||scope!==active||!['WARN','FAIL'].includes(outcome)||!['HTTP','BROWSER_CONSOLE','BROWSER_NETWORK','BROWSER_PROTECTION'].includes(rule))return
   if(rule==='BROWSER_NETWORK'&&/^HTTP [23]\d\d -> /.test(String(detail)))return
   const event={outcome,rule,url:String(url).slice(0,2048),location:String(location).slice(0,500),detail:String(detail).slice(0,500),observedAt:new Date().toISOString(),attribution:rule==='HTTP'||rule==='BROWSER_NETWORK'?'REQUEST_STARTED_DURING_STEP':'OBSERVED_DURING_STEP'}
   const key=JSON.stringify([event.outcome,event.rule,event.url,event.location,event.detail]);if(scope.keys.has(key))return;scope.keys.add(key)
   if(scope.events.length>=30){scope.truncated=true;return}scope.events.push(event)
  },
  finish(scope,outcome,detail){
   if(active===scope)active=null
   const errors=scope.events.length||scope.truncated,unsettled=scope.pending>0
   return {outcome:outcome==='PASS'&&(errors||unsettled)?'WARN':outcome,detail:outcome==='PASS'&&errors?'EXPECTATION_MET_WITH_DIAGNOSTICS':outcome==='PASS'&&unsettled?'EXPECTATION_MET_WITH_PENDING_REQUESTS':detail,assertionOutcome:outcome,assertionDetail:detail,diagnostics:scope.events,diagnosticsTruncated:scope.truncated,pendingRequests:scope.pending,requestsObserved:scope.requests}
  }
 }
}
