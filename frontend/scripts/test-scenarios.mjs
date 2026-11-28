import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {writeFile} from 'node:fs/promises'
import {runBrowserAudit} from './browser-audit-worker.mjs'
import {runScenario} from './run-scenario.mjs'
const origin='https://scenario.fixture.example',requests=[]
const html=`<title>Scenario fixture</title><h1>Scenario fixture</h1><label for="search">Search</label><input id="search"><button id="show" onclick="document.querySelector('#modal').hidden=false">Show details</button><div id="modal" hidden><p>Ready</p><button id="close" onclick="document.querySelector('#modal').hidden=true">Close details</button></div><div id="transparent" style="opacity:0">Ready</div><button id="dead">Dead control</button><button id="blocked" onclick="fetch('/save',{method:'POST'}).catch(()=>{})">Request data</button><a id="next" href="/next">Next page</a><p id="status">Ready</p>`
const server=createServer(async(req,res)=>{
 if(req.headers.authorization!=='Bearer scenario-token'){res.writeHead(403);res.end();return}
 let input='';for await(const chunk of req)input+=chunk
 const target=new URL(JSON.parse(input).url)
 if(target.origin==='http://scenario.fixture.example'){res.setHeader('content-type','application/json');res.end(JSON.stringify({status:302,headers:{location:origin+'/'},body:''}));return}
 assert.equal(target.origin,origin);requests.push(target.pathname)
 res.setHeader('content-type','application/json');res.end(JSON.stringify({status:200,headers:{'content-type':'text/html;charset=utf-8'},body:Buffer.from(target.pathname==='/next'?'<title>Next</title><h1>Next</h1>':html).toString('base64')}))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const config={url:origin+'/',bridge:`http://127.0.0.1:${server.address().port}/fetch`,token:'scenario-token'}
const step=(action,selector,expectation,expectedSelector,expected=null,value=null)=>({action,selector,expectation,expectedSelector,expected,value,timeoutMs:500})
const run=steps=>runBrowserAudit({...config,scenario:{id:17,name:'Declared workflow',version:2,targetRevision:0,startPath:'/',steps}})
try{
 let backgroundBlocked=0
 const observation=await runScenario({page:{url:()=>origin+'/',title:async()=>'Observation',locator:()=>({count:async()=>1,evaluate:async()=>{backgroundBlocked++;return true}})},config:{url:origin+'/',scenario:{steps:[step('ASSERT','','VISIBLE','body')],startPath:'/'}},navigate:async()=>{},step:async(action,target,perform,options)=>{await perform();return {action,index:1,...(options.validate?await options.validate():{outcome:'PASS'})}},screenshot:async()=>null,progress:async()=>{},cancelled:()=>false,blocked:()=>backgroundBlocked,deadline:Date.now()+10000,unsafe:/$^/,settleOrigin:()=>{}})
 assert.equal(observation.executionPlan[0].status,'PASS','An observed matching ASSERT is independent of unrelated blocked background requests')
 const healthy=await run([step('FILL','#search','VALUE','#search','RamIO','RamIO'),step('CLICK','#show','VISIBLE','#modal'),step('CLICK','#close','HIDDEN','#modal')])
 assert.equal(healthy.scanKind,'SCENARIO');assert.deepEqual(healthy.executionPlan.map(item=>item.status),['PASS','PASS','PASS']);assert.equal(healthy.scenarioSnapshot.version,2)
 assert.ok(healthy.steps.filter(item=>item.planId).every(item=>item.beforeScreenshot&&item.screenshot))
 const broken=await run([step('CLICK','#dead','VISIBLE','#modal'),step('ASSERT','','HIDDEN','#modal')])
 assert.deepEqual(broken.executionPlan.map(item=>item.status),['FAIL','SKIP']);assert.match(broken.executionPlan[0].observed,/USER_EXPECTATION_NOT_MET/);assert.equal(broken.executionPlan[1].reason,'PREVIOUS_STEP_NOT_PASSED')
 const hiddenText=await run([step('ASSERT','','TEXT','#modal','Ready')]);assert.equal(hiddenText.executionPlan[0].status,'FAIL','Hidden text must not satisfy a visible-text expectation')
 const transparent=await run([step('ASSERT','','VISIBLE','#transparent')]);assert.equal(transparent.executionPlan[0].status,'FAIL')
 const blocked=await run([step('CLICK','#blocked','TEXT','#status','Saved')]);assert.equal(blocked.executionPlan[0].status,'SKIP');assert.ok(!requests.includes('/save'))
 const ambiguous=await run([step('ASSERT','','VISIBLE','button')]);assert.equal(ambiguous.executionPlan[0].status,'WARN');assert.equal(ambiguous.failed,0)
 const navigation=await run([step('CLICK','#next','URL','','/next')]);assert.equal(navigation.executionPlan[0].status,'PASS');assert.equal(navigation.screens.length,2)
 const upgraded=await runBrowserAudit({...config,url:'http://scenario.fixture.example/',scenario:{id:18,name:'TLS redirect',version:1,startPath:'/',steps:[step('CLICK','#show','VISIBLE','#modal')]}});assert.equal(upgraded.executionPlan[0].status,'PASS')
 await writeFile(new URL('../../.tools/scenario-fixture-report.json',import.meta.url),JSON.stringify(broken))
 console.log('PASS: declared fill/click/visibility/URL assertions, immutable snapshot, focused screenshots, hidden text failure, dependency stop, ambiguity and blocked-write handling')
}finally{await new Promise(resolve=>server.close(resolve))}
