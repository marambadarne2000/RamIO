/** Drop optional images only; retain observations and a specific reason per removed image. */
export function trimTimelineImages(report,maxBytes=30*1024*1024){
 let size=Buffer.byteLength(JSON.stringify(report))
 for(const step of report.steps??[]){
  if(size<maxBytes)break
  for(const field of ['beforeScreenshot','screenshot'])if(step[field]){
   size-=Buffer.byteLength(step[field]);step[field]=null
   const side=field==='beforeScreenshot'?'before':'after'
   if(step.screenshotEvidence?.[side]){step.screenshotEvidence[side].status='UNAVAILABLE';step.screenshotEvidence[side].reason='REPORT_SIZE_BUDGET'}
   report.limited=true
  }
 }
 return report
}
