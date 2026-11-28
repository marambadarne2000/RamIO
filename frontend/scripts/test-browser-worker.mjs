import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { writeFile } from 'node:fs/promises'
import { runBrowserAudit } from './browser-audit-worker.mjs'
let escapedNetworkHits=0,flakyRequests=0
const trap=createServer((req,res)=>{escapedNetworkHits++;res.end('private')})
await new Promise(resolve=>trap.listen(0,'127.0.0.1',resolve))
const attempted=[]
const root=`<!doctype html><title>Fixture</title><script src="/asset.js"></script><script src="/redirect.js"></script><script src="/loop.js"></script><script src="/private-redirect.js"></script><script src="/downgrade.js"></script><h1>Home</h1><button onclick="document.querySelector('#guide').hidden=false">Open the user guide</button><div id="guide" hidden>Guide is open</div><button hidden aria-expanded="false">Menu hidden</button><div style="min-width:900px">Wide content</div><a href="/about">About</a><button aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.querySelector('#panel').hidden=false">Menu</button><div id="panel" hidden>Opened menu</div><button aria-expanded="false">Menu unchanged</button><button aria-controls="panel" onclick="fetch('/delete',{method:'POST'})">Delete</button><form><button>Submit</button></form><script>console.error('fixture console error');fetch('http://127.0.0.1:${trap.address().port}/secret').catch(()=>{});fetch('/write',{method:'POST',body:'unsafe'}).catch(()=>{});new WebSocket('ws://127.0.0.1:${trap.address().port}');</script>`
const bridge=createServer(async(req,res)=>{
  if(req.headers.authorization!=='Bearer fixture-token'){res.writeHead(403);res.end();return}
  let input='';for await(const chunk of req)input+=chunk
  const url=JSON.parse(input).url;attempted.push(url)
  if(url==='http://fixture.example/start'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:302,headers:{location:'https://fixture.example/'},body:''}));return}
  if(new URL(url).origin!=='https://fixture.example'){res.writeHead(422);res.end('{}');return}
  const path=new URL(url).pathname
  if(['/loop.js','/private-redirect.js','/downgrade.js'].includes(path)){const location=path==='/loop.js'?'/loop.js':path==='/private-redirect.js'?`http://127.0.0.1:${trap.address().port}/private-resource`:'http://fixture.example/insecure.js';res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:302,headers:{location},body:''}));return}
  if(path==='/redirect.js'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:302,headers:{location:'/final.js'},body:''}));return}
  if(path==='/final.js'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:200,headers:{'content-type':'application/javascript'},body:Buffer.from('window.redirectAssetReady=true').toString('base64')}));return}
  if(path==='/flaky'&&++flakyRequests>=3){res.writeHead(422);res.end('{}');return}
  if(path==='/asset.js'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:200,headers:{'content-type':'application/javascript'},body:Buffer.from('window.fixtureAssetLoaded=true').toString('base64')}));return}
  const body=path==='/empty'?'<title>Empty</title>':path==='/about'?'<title>About</title><h1>About us</h1>':root
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:200,headers:{'content-type':'text/html;charset=utf-8'},body:Buffer.from(body).toString('base64')}))
})
await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve))
try {
  const report=await runBrowserAudit({url:'http://fixture.example/start',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,token:'fixture-token'})
  await writeFile(new URL('../../.tools/browser-worker-fixture-report.json',import.meta.url),JSON.stringify(report))
  assert.equal(new Set(report.findings.map(f=>JSON.stringify(f))).size,report.findings.length,'Repeated resets must not duplicate identical findings')
  assert.ok(report.steps.some(step=>step.action==='CLICK'&&step.target==='Open the user guide'&&step.outcome==='PASS'),'Plain read-only guide buttons should be tested')
  assert.ok(report.findings.some(f=>f.rule==='RESOURCE_REDIRECT'&&f.outcome==='PASS'))
  assert.ok(report.coverage.attemptedInteractions>0)
  assert.ok(report.cachedResources>0,'Repeated static assets should be served from the bounded scan cache')
  assert.equal(attempted.filter(url=>url.endsWith('/asset.js')).length,1)
  assert.ok(report.steps.some(s=>s.action==='REFRESH'&&s.outcome==='PASS'))
  assert.ok(report.steps.some(s=>s.action==='NAVIGATE'&&s.target==='About'&&s.afterUrl.endsWith('/about')))
  assert.ok(report.steps.some(s=>s.action==='CLICK'&&s.target==='Menu'&&s.outcome==='PASS'))
  assert.ok(report.steps.some(s=>s.target==='Menu unchanged'&&s.outcome==='FAIL'))
  assert.ok(report.steps.some(s=>s.action==='MOBILE'&&s.outcome==='WARN'&&s.detail==='MOBILE_HORIZONTAL_OVERFLOW'))
  assert.ok(report.steps.some(s=>s.screenshot?.startsWith('data:image/jpeg;base64,')))
  assert.ok(report.findings.some(f=>f.rule==='BROWSER_CONSOLE'))
  assert.ok(!attempted.some(url=>url.endsWith('/write')||url.endsWith('/delete')))
  assert.ok(!attempted.includes('http://fixture.example/insecure.js'),'HTTPS resource redirects must not downgrade to HTTP')
  assert.ok(report.findings.some(f=>f.rule==='BROWSER_NETWORK'&&/redirect/i.test(f.detail)))
  assert.equal(escapedNetworkHits,0,'Untrusted page must never reach localhost directly')
  assert.ok(report.findings.some(f=>f.outcome==='SKIP'&&f.location==='POST'))
  const empty=await runBrowserAudit({url:'https://fixture.example/empty',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,token:'fixture-token'})
  assert.ok(empty.steps.length>=3)
  assert.ok(empty.steps.every(step=>step.outcome==='WARN'&&step.detail.startsWith('EMPTY_DOCUMENT')))
  assert.equal(empty.passed,0)
  assert.equal(empty.errorPercent,null)
  const flaky=await runBrowserAudit({url:'https://fixture.example/flaky',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,token:'fixture-token'})
  assert.equal(flakyRequests,2,'The source page should load once and refresh once, without repeated resets for each hyperlink')
  assert.ok(flaky.screens.some(screen=>screen.url.endsWith('/about')))
  assert.ok(!report.steps.some(step=>step.action==='CLICK'&&step.target==='Menu hidden'))
  console.log(JSON.stringify({realBrowser:true,initialHttpsRedirect:true,refresh:true,navigation:true,observableMenuChange:true,brokenAriaContractIsFailure:true,mobile:true,screenshots:true,consoleEvidence:true,writeRequestsBlocked:true,directNetworkBlocked:true,emptyPageIsInconclusive:true}))
}finally{await new Promise(resolve=>bridge.close(resolve));await new Promise(resolve=>trap.close(resolve))}
