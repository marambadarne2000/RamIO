import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {runBrowserAudit} from './browser-audit-worker.mjs'
const origin='https://catalog.fixture.example'
const home='<title>Large catalog</title><h1>Catalog</h1>'+Array.from({length:201},(_,i)=>`<a id="link-${i}" href="/help">Help ${i}</a>`).join('')+'<a id="tail-link" href="/tail">Tail</a>'
const bridge=createServer(async(req,res)=>{
 assert.equal(req.headers.authorization,'Bearer catalog-token')
 let raw='';for await(const chunk of req)raw+=chunk
 const input=JSON.parse(raw),url=new URL(input.url);assert.equal(url.origin,origin)
 const body=url.pathname==='/'?home:`<title>${url.pathname}</title><h1>Destination</h1>`
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:200,headers:{'content-type':'text/html'},body:Buffer.from(body).toString('base64')}))
})
await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve))
try{
 const report=await runBrowserAudit({url:origin+'/',bridge:`http://127.0.0.1:${bridge.address().port}/fetch`,token:'catalog-token'})
 const tail=report.coverageInventory.elements.find(item=>item.selector==='#tail-link')
 assert.ok(tail);assert.equal(tail.status,'NOT_CHECKED');assert.ok(tail.reasons.includes('DISCOVERY_ONLY'))
 assert.ok(report.coverageInventory.pages.some(item=>item.url===origin+'/tail'&&item.status==='VISITED'),'A link beyond the first 200 action candidates must still discover its destination')
 assert.ok(!report.executionPlan.some(item=>item.selector==='#tail-link'),'Do not invent a click for a page opened directly')
 assert.ok(report.limited,'Action limits must remain visible')
 console.log('PASS: 202-link real browser page; link beyond action limit inventoried, destination explored, unexecuted click not claimed')
}finally{await new Promise(resolve=>bridge.close(resolve))}
