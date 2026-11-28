import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdir,writeFile} from 'node:fs/promises'
import {runBrowserAudit} from './browser-audit-worker.mjs'
const origin='https://system.fixture.example'
const pages={
 '/':`<title>Workspace</title><h1>Workspace</h1><script src="https://www.google-analytics.com/analytics.js"></script><a id="projects" href="/projects">Projects</a><button id="menu" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.querySelector('#help').hidden=false">Menu</button><a id="dropdown" href="#not-a-section" aria-expanded="false" onclick="event.preventDefault();this.setAttribute('aria-expanded','true')">Demos</a><a id="help" href="/help" hidden>Help</a><a href="/login">Sign in</a><button id="broken" aria-expanded="false">Broken menu</button><button id="delete" onclick="fetch('/delete',{method:'POST'})">Delete record</button>`,
 '/projects':`<title>Projects</title><h1>Projects</h1><label for="email">Email</label><input id="email" type="email" required><label for="quantity">Quantity</label><input id="quantity" type="number" min="2"><img id="broken-image" src="/missing.png" width="60" height="60" alt="Project"><label for="choice">Choice</label><select id="choice"><option value="a">A</option><option value="b">B</option></select><label for="check">Checkbox</label><input id="check" type="checkbox"><label for="slider">Range</label><input id="slider" type="range"><form><button>Continue</button></form><a href="/help">Help</a>`,
 '/help':`<title>Help</title><h1>Help</h1><a id="missing-anchor" href="#absent-section">Missing section</a><button id="guide" onclick="document.querySelector('#content').hidden=false">Open the user guide</button><p id="content" hidden>Guide steps</p>`,
 '/login':`<title>Login</title><h1>Login</h1><form><label for="password">Password</label><input id="password" type="password"><button>Sign in</button></form>`,
 '/noise':`<title>Noise</title><h1>Noise</h1><input id="invisible" style="visibility:hidden"><input id="transparent" style="opacity:0"><button id="late-failure" aria-expanded="false">Broken menu</button><script>for(let i=0;i<1600;i++)console.error('noise-'+i)</script>`
}
const requests=[],updates=[]
let cancellation=false
const bridge=createServer(async(req,res)=>{
 if(req.headers.authorization!=='Bearer explorer-token'){res.writeHead(403);res.end();return}
 let raw='';for await(const chunk of req)raw+=chunk
 if(req.url==='/progress'){updates.push(JSON.parse(raw));res.writeHead(cancellation?409:204);res.end();return}
 const url=new URL(JSON.parse(raw).url);assert.equal(url.origin,origin);requests.push(url.pathname)
 if(url.pathname==='/offline'){res.writeHead(422);res.end('{}');return}
 const body=pages[url.pathname],status=body?200:404
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status,headers:{'content-type':'text/html;charset=utf-8'},body:Buffer.from(body??'Missing').toString('base64')}))
})
await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve))
const config={url:origin+'/',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,progress:`http://127.0.0.1:${bridge.address().port}/progress`,token:'explorer-token'}
try{
 const report=await runBrowserAudit(config)
 assert.equal(report.engineVersion,3)
 assert.equal(report.coverageInventory.wholeSystemVerified,false)
 assert.equal(report.coverageInventory.summary.formsDiscovered,2)
 assert.ok(report.coverageInventory.elements.some(item=>item.type==='FORM'&&item.status==='NOT_CHECKED'&&item.reasons.includes('FORM_SUBMISSION_REQUIRES_SCENARIO')))
 assert.ok(report.coverageInventory.elements.some(item=>item.selector==='#broken'&&item.status==='ATTEMPTED'&&item.stepIndexes.length>0))
 assert.ok(report.coverageInventory.pages.some(item=>item.url===origin+'/help'&&item.status==='VISITED'))
 assert.deepEqual(new Set(report.screens.map(s=>new URL(s.url).pathname)),new Set(['/','/projects','/help','/login']))
 assert.ok(report.screens.every(s=>s.screenshot?.startsWith('data:image/jpeg;base64,')&&s.mobileScreenshot?.startsWith('data:image/jpeg;base64,')))
 assert.ok(report.executionPlan.every(p=>!['PENDING','RUNNING'].includes(p.status)))
 const email=report.executionPlan.find(p=>p.selector==='#email');assert.equal(email.status,'PASS');assert.match(email.expected,/REQUIRED_EMPTY.*EMAIL_INVALID/)
 const quantity=report.executionPlan.find(p=>p.selector==='#quantity');assert.equal(quantity.status,'PASS');assert.equal(quantity.expected,'NUMBER_BELOW_MIN')
 const broken=report.executionPlan.find(p=>p.selector==='#broken');assert.equal(broken.status,'FAIL')
 assert.equal(report.steps.find(s=>s.planId===broken.id).index,broken.stepIndex)
 assert.ok(report.findings.some(f=>f.rule==='BROWSER_INTERACTION'&&f.location==='#broken'))
 assert.ok(report.findings.some(f=>f.rule==='BROWSER_IMAGE'&&f.location==='#broken-image'))
 assert.ok(report.executionPlan.some(p=>p.target==='Help'&&p.status==='PASS'),'Dynamically revealed links must be tested')
 assert.ok(report.executionPlan.some(p=>p.reason==='AUTH_REQUIRED'))
 assert.ok(report.executionPlan.some(p=>p.reason==='FORM_SUBMISSION_REQUIRES_SCENARIO'))
 assert.ok(!requests.includes('/delete')&&requests.includes('/login'),'Public login page is readable; credentials and form submission remain excluded')
 assert.ok(report.executionPlan.some(p=>p.selector==='#dropdown'&&p.status==='PASS'))
 assert.ok(!report.findings.some(f=>f.location==='#dropdown'&&f.outcome==='FAIL'))
 assert.ok(updates.some(p=>p.pagesVisited>=2&&p.actionsAttempted>0))
 assert.ok(report.executionPlan.some(p=>p.selector==='#missing-anchor'&&p.status==='FAIL'&&p.observed==='ANCHOR_TARGET_MISSING'));assert.equal(report.businessRulesVerified,false)
 assert.ok(['#choice','#check','#slider'].every(selector=>report.executionPlan.some(p=>p.selector===selector&&p.status==='PASS')))
 assert.ok(report.steps.some(s=>s.selector==='#broken'&&s.beforeScreenshot?.startsWith('data:image/jpeg;base64,')))
 await mkdir(new URL('../../.tools/',import.meta.url),{recursive:true})
 await writeFile(new URL('../../.tools/system-explorer-fixture.json',import.meta.url),JSON.stringify(report))
 const offline=await runBrowserAudit({...config,url:origin+'/offline'})
 assert.ok(!offline.steps.some(s=>s.action==='REFRESH'),'Do not pretend to refresh chrome-error pages')
 assert.equal(offline.pagesScanned,0)
 const noisy=await runBrowserAudit({...config,url:origin+'/noise'})
 assert.ok(noisy.truncatedFindings>0)
 assert.ok(noisy.failed>0)
 assert.equal(noisy.findings.filter(f=>f.outcome==='FAIL').length,noisy.failed,'Late failed evidence must survive a full diagnostic log')
 assert.ok(!noisy.findings.some(f=>f.rule==='INPUT_LABEL'&&['#invisible','#transparent'].includes(f.location)))
 cancellation=true
 const cancelled=await runBrowserAudit(config)
 assert.ok(cancelled.limited);assert.equal(cancelled.coverage.attemptedInteractions,0)
 console.log('PASS: multi-screen exploration, dynamic links, native input constraints, broken ARIA contract and image, screenshot evidence, linked execution plan, auth/write exclusions, progress and cancellation')
}finally{await new Promise(resolve=>bridge.close(resolve))}
