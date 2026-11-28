import {createActionObservations} from './action-observations.mjs'
import {trimTimelineImages} from './report-images.mjs'
import { browserOptions } from './browser-options.mjs'
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { exploreSystem } from './explore-system.mjs'
import { runScenario } from './run-scenario.mjs'

export async function runBrowserAudit(config) {
  const testMode=config.scenario?.profile?.mode==='TEST_ENVIRONMENT'
  const sensitive=new Set(Object.values(config.secrets??{}).filter(Boolean))
  const structuralKeys=new Set(['id','planId','outcome','status','mode','scanKind','rule','kind','action','stage','type','selector','expectedSelector','expected','reason','assertionOutcome','executionState','attribution','scope','fallbackReason'])
  const scrub=(value,key='')=>typeof value==='string'&&!value.startsWith('data:image/')&&!/^\{\{[A-Za-z][A-Za-z0-9_]*\}\}$|^HTTP \d{3}$/.test(value)&&!structuralKeys.has(key)?[...sensitive].sort((a,b)=>b.length-a.length).reduce((text,secret)=>text.split(secret).join('[REDACTED]').split(encodeURIComponent(secret)).join('[REDACTED]'),value):Array.isArray(value)?value.map(item=>scrub(item)):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([name,item])=>[name,scrub(item,name)])):value
  let origin=new URL(config.url).origin,rootUrl=config.url,initialNavigation=true,pendingNavigation=null
  const observations=createActionObservations()
  const steps=[],findings=[],findingKeys=new Set()
  const totals={PASS:0,FAIL:0,WARN:0,SKIP:0}
  let requests=0,observedRequests=0,limited=false,browser
  const excludedNoiseHosts=new Set()
  const resourceCache=new Map()
  let cacheBytes=0,cacheHits=0
  let inFlight=0
  const networkWaiters=[]
  async function networkSlot() {
    if(inFlight<3)inFlight++
    else await new Promise(resolve=>networkWaiters.push(resolve))
    return ()=>{const next=networkWaiters.shift();if(next)next();else inFlight--}
  }
  const deadline=Date.now()+(config.scenario?240000:900000)
  let scenarioBlocked=0
  let cancelled=false,lastProgress=0
  async function progress(value){
    if(!config.progress||Date.now()-lastProgress<800)return
    lastProgress=Date.now()
    try{const response=await fetch(config.progress,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.token}`},body:JSON.stringify(scrub({...value,updatedAt:new Date().toISOString()})),signal:AbortSignal.timeout(3000)});if(response.status===409)cancelled=true}catch{/* A telemetry failure is not a website failure. */}
  }
  const unsafe=/(?:delete|remove|logout|signout|checkout|payment|purchase|submit|subscribe|register|login|signin|add.to.cart|\bpay\b|מחיק|מחק|רכיש|תשלום|שליח|שלח|התנתק|התחבר|הרשמ|حذف|شراء|دفع|إرسال|تسجيل|удал|купить|оплат|отправ|войти)/i
  const unsafeNavigation=/(?:delete|remove|logout|signout|checkout|payment|purchase|subscribe|add.to.cart|\bpay\b|מחיק|מחק|רכיש|תשלום|התנתק|حذف|شراء|دفع|удал|купить|оплат)/i
  const readOnlyUrl=url=>{try{const parsed=new URL(url);return ['http:','https:'].includes(parsed.protocol)&&!unsafeNavigation.test(decodeURIComponent(parsed.pathname+parsed.search))}catch{return false}}
  const finding=(outcome,rule,page,location,detail,scope=observations.current())=>{
    observations.record(scope,outcome,rule,page,location,detail)
    const entry={outcome,rule,page,location,detail:String(detail).slice(0,500)}
    const key=JSON.stringify(entry)
    if(findingKeys.has(key))return
    findingKeys.add(key);totals[outcome]=(totals[outcome]??0)+1
    if(findings.length>=1500){
      limited=true
      if(outcome==='FAIL'){
        let replace=findings.findLastIndex(value=>value.outcome==='SKIP')
        if(replace<0)replace=findings.findLastIndex(value=>value.outcome==='WARN')
        if(replace>=0)findings[replace]=entry
      }
      return
    }
    findings.push(entry)
  }
  try {
    browser=await chromium.launch({...browserOptions(),proxy:{server:'http://127.0.0.1:9',bypass:'<-loopback>'},args:['--disable-quic','--disable-background-networking','--dns-prefetch-disable','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']})
    const context=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block',acceptDownloads:false,permissions:[]})
    await context.routeWebSocket('**/*',socket=>{finding('SKIP','BROWSER_NETWORK',socket.url(),'WebSocket','WebSocket disabled in isolated scan');socket.close()})
    await context.route('**/*',async route=>{
      const requestScope=observations.current()
      const requestFinding=(...args)=>finding(...args,requestScope)
      const request=route.request(),url=request.url()
      const host=new URL(url).hostname
      const noise=/(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.com|clarity\.ms|hotjar\.com)$/.test(host)
      if(noise&&new URL(url).origin!==origin){
        if(!excludedNoiseHosts.has(host)){excludedNoiseHosts.add(host);requestFinding('SKIP','BROWSER_SCOPE',origin,host,'Third-party advertising or telemetry excluded; not a website defect')}
        await route.abort();return
      }
      if(++observedRequests>8000||Date.now()>deadline||cancelled){limited=true;requestFinding('SKIP','LIMIT',url,'request','Browser request/time budget');await route.abort();return}
      const same=new URL(url).origin===new URL(config.url).origin
      let allowed=request.method()==='GET'&&(readOnlyUrl(url)||testMode&&same)
      if(testMode&&same&&(config.scenario.profile.writes??[]).some(rule=>rule.method===request.method()&&rule.path===new URL(url).pathname))allowed=true
      if(request.isNavigationRequest()&&new URL(url).origin!==origin)allowed=false
      if(!allowed){if(config.scenario&&(request.isNavigationRequest()||new URL(url).origin===origin))scenarioBlocked++;requestFinding('SKIP','BROWSER_NETWORK',url,request.method(),'Request excluded by read-only/same-origin navigation policy');await route.abort();return}
      observations.requestStarted(requestScope)
      let releaseNetwork
      try {
        const cacheable=!testMode&&['script','stylesheet','image','font','media'].includes(request.resourceType())
        const cached=cacheable?resourceCache.get(url):null
        if(cached){cacheHits++;await route.fulfill(cached);return}
        if(requests>=2000){limited=true;requestFinding('SKIP','LIMIT',origin,'request','Network request budget');await route.abort();return}
        requests++
        releaseNetwork=await networkSlot()
        if(Date.now()>deadline)throw Error('Scan time budget exceeded')
        const body=request.postDataBuffer();if(body?.length>65536)throw Error('Request body budget exceeded')
        const payload=testMode?{url,method:request.method(),headers:await request.allHeaders(),body:body?.toString('base64')??''}:{url}
        const reply=await fetch(config.bridge,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.token}`},body:JSON.stringify(payload),signal:AbortSignal.timeout(9000)})
        if(!reply.ok)throw Error('Resource blocked, unavailable, or over budget')
        let data=await reply.json()
        if(data.status>=300&&data.status<400&&data.headers.location){
          const redirected=new URL(data.headers.location,url).href
          const main=request.isNavigationRequest()&&request.frame()===page.mainFrame()
          if(main&&(readOnlyUrl(redirected)||testMode&&new URL(redirected).origin===origin)&&(initialNavigation||new URL(redirected).origin===origin)){
            pendingNavigation=redirected
            requestFinding('WARN','BROWSER_NETWORK',url,'redirect',`HTTP ${data.status} -> ${redirected}`)
            await route.fulfill({status:200,headers:data.headers['set-cookie']?{'set-cookie':data.headers['set-cookie']}:{},contentType:'text/html',body:'<title>Redirect pending</title>'});return
          }
          if(main){if(config.scenario)scenarioBlocked++;requestFinding('SKIP','BROWSER_NETWORK',url,'redirect','Navigation outside the allowed origin');await route.abort();return}
          const visited=new Set([url])
          let resourceUrl=url
          for(let hop=0;data.status>=300&&data.status<400&&data.headers.location;hop++){
            const next=new URL(data.headers.location,resourceUrl).href
            if(hop>=5||visited.has(next)||!readOnlyUrl(next)||new URL(resourceUrl).protocol==='https:'&&new URL(next).protocol!=='https:'||requests>=2000||Date.now()>deadline)throw Error('Resource redirect limit or excluded target')
            visited.add(next);requests++
            const redirectedReply=await fetch(config.bridge,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.token}`},body:JSON.stringify({url:next}),signal:AbortSignal.timeout(9000)})
            if(!redirectedReply.ok)throw Error('Redirect target blocked or unavailable')
            data=await redirectedReply.json();resourceUrl=next
          }
          requestFinding('PASS','RESOURCE_REDIRECT',url,request.resourceType(),`Validated resource redirect resolved: ${resourceUrl}`)
          if(['stylesheet','script'].includes(request.resourceType())&&/(?:from\s*['"]\.|import\s*\(['"]\.|url\(\s*['"]?\.\.?\/)/.test(Buffer.from(data.body,'base64').toString('utf8')))requestFinding('WARN','RESOURCE_REDIRECT',url,'coverage','Redirected code contains relative resource references; their final base requires verification')
        }
        if(config.scenario&&[401,403,429].includes(data.status)&&new URL(url).origin===origin)scenarioBlocked++
        if(data.status>=400)requestFinding('FAIL','HTTP',url,request.resourceType(),`HTTP ${data.status}`)
        const resource={status:data.status,headers:data.headers,body:Buffer.from(data.body,'base64')}
        if(cacheable&&data.status>=200&&data.status<300&&cacheBytes+resource.body.length<=12582912){resourceCache.set(url,resource);cacheBytes+=resource.body.length}
        await route.fulfill(resource)
      }catch(error){if(config.scenario&&new URL(url).origin===origin)scenarioBlocked++;requestFinding('WARN','BROWSER_NETWORK',url,request.resourceType(),'Resource blocked or unavailable through validated network bridge: '+String(error.message));await route.abort().catch(()=>{})}
      finally{releaseNetwork?.();observations.requestFinished(requestScope)}
    })
    const page=await context.newPage()
    context.on('page',popup=>{if(popup!==page){if(config.scenario)scenarioBlocked++;finding('SKIP','BROWSER_ACTION',popup.url(),'popup','Popup excluded');void popup.close()}})
    page.on('dialog',dialog=>{if(config.scenario)scenarioBlocked++;finding('SKIP','BROWSER_ACTION',page.url(),'dialog',dialog.type()+': '+dialog.message());void dialog.dismiss()})
    page.on('pageerror',error=>finding('WARN','BROWSER_CONSOLE',page.url(),'JavaScript',testMode?'JavaScript error in authenticated test session; message redacted':error.stack||error.message))
    page.on('console',message=>{if(message.type()==='error'){const location=message.location();try{if(excludedNoiseHosts.has(new URL(location.url).hostname))return}catch{}finding('WARN',/cdn-cgi\/challenge-platform/.test(location.url)?'BROWSER_PROTECTION':'BROWSER_CONSOLE',page.url(),`${location.url||'console.error'}:${location.lineNumber+1}:${location.columnNumber+1}`,testMode?'Browser error in authenticated test session; message redacted':message.text())}})
    page.setDefaultTimeout(3500);page.setDefaultNavigationTimeout(15000)
    async function navigate(url) {
      let next=url,response
      for(let hop=0;hop<6;hop++){
        if(initialNavigation)origin=new URL(next).origin
        pendingNavigation=null
        response=await page.goto(next,{waitUntil:'domcontentloaded'})
        if(!pendingNavigation)return response
        next=pendingNavigation
      }
      throw Error('REDIRECT_LIMIT')
    }
    const signature=async()=>createHash('sha256').update(await page.locator('body').innerText().catch(()=>'')).digest('hex')+JSON.stringify(await page.locator('[aria-expanded=true],[role=tab][aria-selected=true]').evaluateAll(nodes=>nodes.map(node=>node.outerHTML.slice(0,300))).catch(()=>[]))
    let timelineImageChars=0
    const captureScreenshot=async(screenEvidence=false,selector='')=>{try{
      if(testMode)for(const cookie of await context.cookies())if(cookie.value)sensitive.add(cookie.value)
      let clip,fallbackReason=null
      if(selector&&selector!=='document'){
        const bounds=await page.locator(selector).boundingBox().catch(()=>null)
        if(bounds){const viewport=page.viewportSize();const x=Math.max(0,bounds.x-40),y=Math.max(0,bounds.y-60);const width=Math.min(viewport.width-x,bounds.width+80),height=Math.min(viewport.height-y,Math.max(160,bounds.height+120));if(width>0&&height>0)clip={x,y,width,height}}
      }
      if(selector&&selector!=='document'&&!clip)fallbackReason='ELEMENT_CONTEXT_UNAVAILABLE'
      let bytes
      const mask=testMode?[page.locator('input,textarea,[contenteditable=true]'),...[...sensitive].map(value=>page.getByText(value,{exact:false}))]:[]
      for(const quality of [45,25,10]){bytes=await page.screenshot({type:'jpeg',quality,clip,mask,animations:'disabled',timeout:3500});if(bytes.length<100000)break}
      if(bytes.length>=100000){limited=true;return {status:'UNAVAILABLE',reason:'IMAGE_SIZE_LIMIT',image:null,scope:clip?'element-context':'viewport',selector}} 
      const image='data:image/jpeg;base64,'+bytes.toString('base64')
      // Reserve screen-map images separately; the serialized report must stay below the 32 MiB bridge limit.
      if(!screenEvidence){if(timelineImageChars+image.length>16*1024*1024){limited=true;return {status:'UNAVAILABLE',reason:'TIMELINE_IMAGE_BUDGET',image:null,scope:clip?'element-context':'viewport',selector}} timelineImageChars+=image.length}
      return {status:'SAVED',reason:null,image,scope:clip?'element-context':'viewport',selector,fallbackReason}
    }catch{limited=true;return {status:'UNAVAILABLE',reason:'CAPTURE_FAILED',image:null,scope:'viewport',selector}}}
    const screenshot=async(...args)=>(await captureScreenshot(...args)).image
    const visibleContent=()=>page.evaluate(()=>{
      if(document.body?.innerText.trim())return true
      return [...document.querySelectorAll('img,svg,canvas,video')].some(node=>{
        const box=node.getBoundingClientRect(),style=getComputedStyle(node)
        return box.width>0&&box.height>0&&style.visibility!=='hidden'&&style.display!=='none'&&(node.tagName!=='IMG'||node.naturalWidth>0)
      })
    }).catch(()=>false)
    async function step(action,target,operation,{observe=false,validate,expected='',selector='',afterSelector='',planId=null}={}) {
      if(Date.now()>deadline){limited=true;return}
      const findingOffset=findings.length
      const startedAt=new Date().toISOString(),beforeUrl=page.url(),before=observe?await signature():null
      if(selector&&selector!=='document')await page.locator(selector).scrollIntoViewIfNeeded({timeout:1000}).catch(()=>{})
      const beforeEvidence=beforeUrl==='about:blank'?{status:'NOT_APPLICABLE',reason:'INITIAL_PAGE_NOT_OPENED',image:null,scope:'viewport',selector}:await captureScreenshot(false,selector)
      const beforeScreenshot=beforeEvidence.image
      const observationScope=observations.start()
      let operationCompleted=false
      let outcome='PASS',detail='COMPLETED',httpStatus=null
      try {
        let response=await operation()
        operationCompleted=true
        if(pendingNavigation)response=await navigate(pendingNavigation)
        await page.waitForLoadState('networkidle',{timeout:800}).catch(()=>{})
        await page.waitForTimeout(200)
        httpStatus=response?.status?.()??null
        if(config.scenario&&validate){const checked=await validate();outcome=checked.outcome;detail=checked.detail}
        else if(findings.slice(findingOffset).some(f=>f.outcome==='FAIL'&&f.location==='document')){outcome='FAIL';detail='HTTP_NAVIGATION_FAILED'}
        else if(action==='MOBILE'&&findings.slice(findingOffset).some(f=>f.rule==='BROWSER_LAYOUT')){outcome='WARN';detail='MOBILE_HORIZONTAL_OVERFLOW'}
        else if(httpStatus>=400){outcome='FAIL';detail=`HTTP ${httpStatus}`}
        else if(['OPEN','REFRESH','RESET','MOBILE'].includes(action)&&!await visibleContent()){outcome='WARN';detail='EMPTY_DOCUMENT — visible page content was not established'}
        else if(validate){const checked=await validate();outcome=checked.outcome;detail=checked.detail}
        else if(observe&&page.url()===beforeUrl&&before===await signature()){outcome='WARN';detail='NO_OBSERVABLE_CHANGE — requires a defined expected result'}
        else detail=observe?'OBSERVABLE_CHANGE — business correctness not asserted':'PAGE_RENDERED'
      }catch(error){outcome='WARN';detail='INCONCLUSIVE: '+String(error.message).slice(0,250)}
      if(config.scenario&&afterSelector)await page.locator(afterSelector).scrollIntoViewIfNeeded({timeout:500}).catch(()=>{})
      const afterEvidence=await captureScreenshot(false,afterSelector||selector)
      const image=afterEvidence.image
      const withoutImage=({image,...metadata})=>metadata
      const observedResult=observations.finish(observationScope,outcome,detail)
      outcome=observedResult.outcome;detail=observedResult.detail
      steps.push({...observedResult,executionState:operationCompleted?'COMPLETED':'INTERRUPTED',index:steps.length+1,action,target,selector,planId,expected,observed:detail,startedAt,finishedAt:new Date().toISOString(),beforeUrl,afterUrl:page.url(),outcome,detail,httpStatus,screenshot:image,beforeScreenshot,screenshotScope:afterEvidence.scope,screenshotEvidence:{before:withoutImage(beforeEvidence),after:withoutImage(afterEvidence)}})
      finding(outcome,'BROWSER_STEP',page.url(),action+' :: '+target,detail)
      return steps.at(-1)
    }
    const exploration=config.scenario?await runScenario({page,config,navigate,step,screenshot:()=>screenshot(true),progress,cancelled:()=>cancelled,blocked:()=>scenarioBlocked,deadline,unsafe,settleOrigin:()=>{initialNavigation=false}}):await exploreSystem({page,startUrl:config.url,navigate,step,finding,screenshot:()=>screenshot(true),readOnlyUrl,unsafe,deadline,progress,cancelled:()=>cancelled,settleOrigin:()=>{initialNavigation=false;if(readOnlyUrl(page.url())){rootUrl=page.url();origin=new URL(rootUrl).origin}}})
    limited ||= exploration.limited
    finding('SKIP','BROWSER_SCOPE',config.url,'coverage',testMode?'Authorized test environment scenario. Only explicitly allowed same-origin writes and declared assertions were tested. Credentials are ephemeral; form inputs are masked in screenshots. No claim of complete business coverage.':config.scenario?'Declared read-only UI scenario. Assertions verify only the stated expectations. Authentication, writes and broader business behavior are not verified.':'Anonymous isolated session. No authenticated workflows, form submissions, purchases, cookies, WebSockets or business assertions. Public-system exploration with explicit UI contracts. Unspecified business rules are not verified.')
    const count=outcome=>totals[outcome]??0
    const passed=count('PASS'),failed=count('FAIL')
    const report={mode:'BROWSER',engineVersion:3,...exploration,cachedResources:cacheHits,url:config.url,finishedAt:new Date().toISOString(),pagesScanned:exploration.screens.filter(screen=>screen.url.startsWith(origin)&&screen.outcome!=='SKIP').length,targetsChecked:requests,passed,failed,warnings:count('WARN'),skipped:count('SKIP'),errorPercent:passed+failed?Math.round(failed*10000/(passed+failed))/100:null,limited,findings,steps,truncatedFindings:findingKeys.size-findings.length}
    // Keep measurements intact; reduce optional timeline images before a large report can exceed storage transport.
    trimTimelineImages(report)
    if(testMode)for(const cookie of await context.cookies())if(cookie.value)sensitive.add(cookie.value)
    return scrub(report)
  }finally{await browser?.close()}
}
if(process.argv[1]?.endsWith('browser-audit-worker.mjs')) {
  let input='';for await(const chunk of process.stdin)input+=chunk
  try {process.stdout.write(JSON.stringify(await runBrowserAudit(JSON.parse(input))))}catch(error){process.stderr.write(String(error));process.exitCode=1}
}
