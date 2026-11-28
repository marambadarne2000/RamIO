import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {writeFile} from 'node:fs/promises'
import {runBrowserAudit} from './browser-audit-worker.mjs'
const root='https://authorized.fixture.example',username='ramio-user-unique',password='ramio-password-unique',session='ramio-session-unique',writes=[]
const server=createServer(async(req,res)=>{
 let payload='';for await(const chunk of req)payload+=chunk;const input=JSON.parse(payload),url=new URL(input.url),method=input.method??'GET'
 assert.equal(url.origin,root);let status=200,headers={'content-type':'text/html'},body=''
 if(url.pathname==='/login'&&method==='GET')body='<title>Login</title><form method="POST" action="/login"><label>User<input id="user" name="user"></label><label>Password<input id="password" type="password" name="password"></label><button id="login">Login</button></form>'
 else if(url.pathname==='/login'&&method==='POST'){const form=new URLSearchParams(Buffer.from(input.body,'base64').toString());assert.equal(form.get('user'),username);assert.equal(form.get('password'),password);writes.push('LOGIN');status=302;headers={location:'/dashboard','set-cookie':`session=${session}; Path=/; Secure; HttpOnly`}}
 else if(url.pathname==='/dashboard'){assert.ok(input.headers.cookie?.includes(`session=${session}`));body=`<title>Dashboard</title><h1>Dashboard</h1><button id="save" onclick="fetch('/api/items',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Fixture'})}).then(r=>r.json()).then(data=>document.querySelector('#result').textContent=data.message)">Save test record</button><p id="result">Not saved</p><button id="forbidden" onclick="fetch('/api/forbidden',{method:'DELETE'}).catch(()=>{})">Try forbidden</button>`}
 else if(url.pathname==='/api/items'&&method==='POST'){assert.ok(input.headers.cookie?.includes(`session=${session}`));writes.push('SAVE');headers={'content-type':'application/json'};body=JSON.stringify({message:'Saved'})}
 else if(url.pathname==='/api/forbidden'){throw Error('An unlisted write reached the bridge')}
 else {status=404;body='Missing'}
 res.setHeader('content-type','application/json');res.end(JSON.stringify({status,headers,body:Buffer.from(body).toString('base64')}))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const step=(action,selector,expectation,expectedSelector,expected=null,value=null)=>({action,selector,expectation,expectedSelector,expected,value,timeoutMs:1000})
try{
 const report=await runBrowserAudit({url:root+'/login',bridge:`http://127.0.0.1:${server.address().port}/fetch`,token:'auth-fixture',secrets:{username,password},scenario:{id:501,name:'Login and save a test record',version:1,startPath:'/login',profile:{mode:'TEST_ENVIRONMENT',writes:[{method:'POST',path:'/login'},{method:'POST',path:'/api/items'}]},steps:[step('FILL','#user','VALUE','#user','{{username}}','{{username}}'),step('FILL','#password','VISIBLE','#login',null,'{{password}}'),step('CLICK','#login','URL','','/dashboard'),step('CLICK','#save','TEXT','#result','Saved'),step('CLICK','#forbidden','TEXT','#result','Should not save')]}})
 assert.deepEqual(report.executionPlan.map(item=>item.status),['PASS','PASS','PASS','PASS','SKIP']);assert.deepEqual(writes,['LOGIN','SAVE'])
 const serialized=JSON.stringify(report);for(const secret of [username,password,session])assert.ok(!serialized.includes(secret),'Credentials or session cookie escaped redaction')
 assert.ok(report.steps.filter(step=>step.planId).every(step=>step.screenshot));assert.ok(report.scenarioSnapshot.profile.writes.length===2)
 await writeFile(new URL('../../.tools/authenticated-fixture-report.json',import.meta.url),serialized)
 const structural=await runBrowserAudit({url:root+'/login',bridge:`http://127.0.0.1:${server.address().port}/fetch`,token:'auth-fixture',secrets:{username:'PASS'},scenario:{id:502,name:'Structural redaction guard',version:1,startPath:'/login',profile:{mode:'TEST_ENVIRONMENT',writes:[]},steps:[step('FILL','#user','VALUE','#user','{{username}}','{{username}}')]}})
 assert.equal(structural.executionPlan[0].status,'PASS','A credential matching a protocol enum must not corrupt the recorded outcome')
 assert.equal(structural.executionPlan[0].id,'scenario-1');assert.equal(structural.steps.at(-1).outcome,'PASS');assert.ok(structural.steps.at(-1).detail.includes('[REDACTED]'))
 console.log('PASS: real login form, POST redirect, isolated session cookies, authenticated write, exact endpoint allowlist, focused screenshots and credential redaction')
}finally{await new Promise(resolve=>server.close(resolve))}
