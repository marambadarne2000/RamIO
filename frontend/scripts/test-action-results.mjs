import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {writeFile} from 'node:fs/promises'
import {runBrowserAudit} from './browser-audit-worker.mjs'
import {chromium} from 'playwright'
const origin='https://action.fixture.example'
const html=`<title>Action evidence</title><h1>Actions</h1>
<button id="clean" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true')">Clean action</button>
<button id="errors" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');console.error('action-fixture-error');fetch('/api-broken')">Open with errors</button>
<button id="failed" aria-expanded="false">Broken action</button>`
const bridge=createServer(async(req,res)=>{
 assert.equal(req.headers.authorization,'Bearer action-token');let raw='';for await(const chunk of req)raw+=chunk
 const url=new URL(JSON.parse(raw).url);assert.equal(url.origin,origin)
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:url.pathname==='/api-broken'?500:200,headers:{'content-type':'text/html'},body:Buffer.from(url.pathname==='/api-broken'?'Server failure':html).toString('base64')}))
})
await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve))
try{
 const report=await runBrowserAudit({url:origin+'/',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,token:'action-token'})
 const clean=report.steps.find(s=>s.action==='CLICK'&&s.selector==='#clean'),errors=report.steps.find(s=>s.action==='CLICK'&&s.selector==='#errors'),failed=report.steps.find(s=>s.action==='CLICK'&&s.selector==='#failed')
 assert.equal(clean.outcome,'PASS');assert.equal(clean.diagnostics.length,0)
 assert.equal(errors.outcome,'WARN');assert.equal(errors.assertionOutcome,'PASS');assert.equal(errors.executionState,'COMPLETED');assert.equal(errors.detail,'EXPECTATION_MET_WITH_DIAGNOSTICS')
 assert.ok(errors.diagnostics.some(e=>e.rule==='HTTP'&&e.url.endsWith('/api-broken')&&e.detail==='HTTP 500'))
 assert.ok(errors.diagnostics.some(e=>e.rule==='BROWSER_CONSOLE'&&e.detail==='action-fixture-error'))
 assert.equal(report.executionPlan.find(p=>p.selector==='#errors').status,'WARN')
 assert.equal(failed.outcome,'FAIL');assert.equal(failed.assertionOutcome,'FAIL')
 assert.ok(errors.beforeScreenshot&&errors.screenshot)
 assert.equal(errors.screenshotEvidence.before.status,'SAVED');assert.equal(errors.screenshotEvidence.after.status,'SAVED');assert.equal(errors.screenshotEvidence.after.scope,'element-context')
 const opening=report.steps.find(s=>s.action==='OPEN');assert.equal(opening.screenshotEvidence.before.reason,'INITIAL_PAGE_NOT_OPENED');assert.equal(opening.screenshotEvidence.after.status,'SAVED')
 await writeFile(new URL('../../.tools/action-results-fixture.json',import.meta.url),JSON.stringify(report))
 const launch=chromium.launch.bind(chromium)
 try{
  chromium.launch=async options=>{const browser=await launch(options),newContext=browser.newContext.bind(browser);browser.newContext=async options=>{const context=await newContext(options),newPage=context.newPage.bind(context);context.newPage=async()=>{const page=await newPage();page.screenshot=async()=>{throw Error('simulated screenshot failure')};return page};return context};return browser}
  const missing=await runBrowserAudit({url:origin+'/',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,token:'action-token'})
  assert.ok(missing.steps.every(s=>s.screenshot===null&&s.screenshotEvidence.after.reason==='CAPTURE_FAILED'))
  assert.equal(missing.steps.find(s=>s.selector==='#failed'&&s.action==='CLICK').outcome,'FAIL','Missing photographs must not overwrite the observed functional result')
  await writeFile(new URL('../../.tools/missing-screenshot-fixture.json',import.meta.url),JSON.stringify(missing))
 }finally{chromium.launch=launch}
 console.log('PASS: real browser clean action, expected UI result with JS/HTTP errors, failed UI contract, linked timeline and before/after screenshots')
}finally{await new Promise(resolve=>bridge.close(resolve))}
