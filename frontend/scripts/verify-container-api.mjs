import assert from 'node:assert/strict'
import { writeFile,readFile } from 'node:fs/promises'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5181'
const stateFile=new URL('../../.tools/container-fixture.json',import.meta.url)
async function api(path,method='GET',data){
  const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(12000)})
  assert.ok(response.ok,`${method} ${path}: ${response.status}`)
  return response.status===204?null:response.json()
}
assert.equal((await api('/api/readiness')).status,'READY')
const document=await fetch(base+'/websites/123/diagnostics')
assert.equal(document.status,200)
assert.ok((await document.text()).includes('id="root"'))
assert.ok(document.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"))
if(process.argv.includes('--after-restart')){
  const saved=JSON.parse(await readFile(stateFile,'utf8'))
  const site=await api(`/api/websites/${saved.id}`)
  assert.equal(site.url,saved.url)
  const history=await api(`/api/websites/${saved.id}/audit/history`)
  assert.ok(history.some(entry=>entry.id===saved.reportId))
  const report=await api(`/api/websites/${saved.id}/audit/reports/${saved.reportId}`)
  assert.equal(report.state,'COMPLETED')
  assert.ok(report.report.steps.length)
  const requirements=await api(`/api/websites/${saved.id}/requirements`)
  assert.ok(requirements.requirements.some(item=>item.id===saved.requirementId&&item.description==='Saved acceptance criteria survive restart.'&&item.scenarioId===saved.scenarioId&&item.status==='NOT_CHECKED'))
  assert.ok((await api(`/api/websites/${saved.id}/scenarios`)).some(item=>item.id===saved.scenarioId&&item.version===1))
  const review=await api(`/api/websites/${saved.id}/reviews/${saved.sourceReviewId}`)
  assert.equal(review.report.codeExecuted,false)
  assert.ok(review.report.findings.some(item=>item.rule==='INVALID_TYPEOF'))
  await api(`/api/websites/${saved.id}`,'DELETE')
  console.log('PASS: container/DB recreation retained website, browser evidence, scenario, client requirement and real source analysis; QA website removed')
}else{
  let inventory=await api('/api/websites')
  // Recover only this verifier's exact fixture after an interrupted isolated run.
  if(inventory.length===1){
    const saved=await readFile(stateFile,'utf8').then(JSON.parse).catch(()=>null)
    if(saved&&inventory[0].id===saved.id&&inventory[0].url===saved.url&&inventory[0].name==='Container verification'&&saved.url.startsWith('https://example.com/container-')){
      await api(`/api/websites/${saved.id}`,'DELETE');inventory=[]
    }
  }
  assert.equal(inventory.length,0,'Container verification requires a dedicated empty database')
  const url=`https://example.com/container-${Date.now()}`
  const site=await api('/api/websites','POST',{name:'Container verification',url})
  await writeFile(stateFile,JSON.stringify({id:site.id,url,reportId:null}))
  const check=await api(`/api/websites/${site.id}/checks`,'POST')
  assert.ok(['UP','DOWN','REDIRECT'].includes(check.status))
  const context=await api(`/api/websites/${site.id}/scenarios/context`)
  const scenario=await api(`/api/websites/${site.id}/scenarios`,'POST',{name:'Container acceptance',startPath:'/',targetRevision:context.targetRevision,steps:[{action:'ASSERT',expectation:'VISIBLE',expectedSelector:'body'}]})
  const requirement=await api(`/api/websites/${site.id}/requirements`,'POST',{title:'Persist acceptance',description:'Saved acceptance criteria survive restart.',taskPath:'/',targetRevision:context.targetRevision,scenarioId:scenario.id,scenarioVersion:scenario.version,stepNumbers:[1]})
  const sourceReview=await api(`/api/websites/${site.id}/reviews/code`,'POST',{files:[{name:'Home.tsx',content:'/*'+'x'.repeat(40000)+'*/\nconst value = typeof x === "undefinded";'}],targetRevision:context.targetRevision,ai:false,consent:false})
  assert.ok(sourceReview.report.findings.some(item=>item.rule==='INVALID_TYPEOF'))
  const accepted=await api(`/api/websites/${site.id}/audit/browser`,'POST')
  const until=Date.now()+160000
  let report
  do{
    await new Promise(resolve=>setTimeout(resolve,1000))
    report=await api(`/api/websites/${site.id}/audit/browser`)
    if(report.state!=='RUNNING')break
  }while(Date.now()<until)
  assert.equal(report.state,'COMPLETED','Browser must run successfully inside the non-root container')
  assert.equal(report.id,accepted.id)
  if(report.report.pagesScanned>0)assert.ok(report.report.steps.some(step=>step.action==='REFRESH'))
  else{
    assert.ok(report.report.limited)
    assert.ok(report.report.steps.some(step=>step.action==='OPEN'&&step.outcome==='WARN'))
    assert.ok(!report.report.steps.some(step=>step.action==='REFRESH'),'A failed browser navigation must not be presented as a page refresh')
    console.log('Public fixture was unavailable; real browser execution returned inconclusive navigation evidence')
  }
  await writeFile(stateFile,JSON.stringify({id:site.id,url,reportId:report.id,scenarioId:scenario.id,requirementId:requirement.id,sourceReviewId:sourceReview.id}))
  console.log('PASS: container readiness, SPA routes, security headers, CRUD, HTTP monitoring and browser evidence')
}
