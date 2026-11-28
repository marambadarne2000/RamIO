import {createCoverageInventory} from './coverage-inventory.mjs'
/** Public-system exploration with explicit, reproducible UI assertions. No business oracle is invented. */
export async function exploreSystem({ page, startUrl, navigate, step, finding, screenshot, settleOrigin, readOnlyUrl, unsafe, deadline, progress, cancelled }) {
  const maxPages=40,maxActions=240,maxPlan=2000
  const screens=[],plan=[],known=new Map(),queue=[],queued=new Set(),visited=new Set(),failedRestore=new Set()
  let actions=0,discovered=0,inspected=0,limited=false,currentScreen=null
  const countedControls=new Set()
  const navigationEdges=new Map()
  const canonical=value=>{const url=new URL(value);if(!/^#!?\//.test(url.hash))url.hash='';return url.href}
  const available=()=>Date.now()<deadline-3000&&!cancelled()
  const emit=stage=>progress({stage,page:page.url(),pagesVisited:screens.length,actionsAttempted:actions,plannedActions:plan.length})
  const addPlan=(kind,target,selector,expected,pageUrl,status='PENDING',reason='')=>{
    const key=JSON.stringify([canonical(pageUrl),kind,selector])
    if(known.has(key))return known.get(key)
    if(plan.length>=maxPlan){limited=true;return null}
    const item={id:`test-${plan.length+1}`,kind,page:pageUrl,target,selector,expected,status,reason,stepIndex:null}
    plan.push(item);known.set(key,item);return item
  }
  const run=async(item,operation,options={})=>{
    if(!item)return
    if(!available()){item.status='SKIP';item.reason=cancelled()?'CANCELLED':'TIME_BUDGET';limited=true;return}
    item.status='RUNNING';await emit('EXECUTING')
    const result=await step(item.kind,item.target,operation,{...options,expected:item.expected,selector:item.selector,planId:item.id})
    if(result){item.status=result.outcome;item.observed=result.detail;item.stepIndex=result.index}
    else {item.status='SKIP';item.reason='TIME_BUDGET';limited=true}
    return result
  }
  const opened=await step('OPEN',startUrl,()=>navigate(startUrl),{expected:`PAGE_VISIBLE: ${startUrl}`})
  settleOrigin()
  const root=readOnlyUrl(page.url())?page.url():startUrl
  const origin=new URL(root).origin
  const inventory=createCoverageInventory({origin,readOnlyUrl})
  inventory.discoverPage(root,startUrl)
  const enqueue=(url,source)=>{
    try{
      const target=canonical(new URL(url,root).href)
      if(new URL(target).origin!==origin||!readOnlyUrl(target)||queued.has(target))return
      if(/\.(?:pdf|zip|docx?|xlsx?|png|jpe?g|gif|svg|webp|mp[34])(?:\?|$)/i.test(target))return
      if(queue.length+screens.length>=500){limited=true;return}
      queued.add(target);queue.push({url:target,source})
    }catch{ /* Invalid targets are reported from their discovered control. */ }
  }
  enqueue(root,startUrl)
  async function discover() {
    const result=await page.locator('a[href],button,[role=button],[role=tab],input:not([type=hidden]),select,textarea').evaluateAll(nodes=>{
      function selector(node){
        if(node.id&&document.querySelectorAll('#'+CSS.escape(node.id)).length===1)return '#'+CSS.escape(node.id)
        if(node.getAttribute('data-testid')){const value='[data-testid="'+CSS.escape(node.getAttribute('data-testid'))+'"]';if(document.querySelectorAll(value).length===1)return value}
        const parts=[];let current=node
        for(let level=0;current&&level<8;level++){
          let part=current.tagName.toLowerCase()
          const parent=current.parentElement
          if(parent){const siblings=[...parent.children].filter(sibling=>sibling.tagName===current.tagName);if(siblings.length>1)part+=`:nth-of-type(${siblings.indexOf(current)+1})`}
          parts.unshift(part)
          if(current.id){parts[0]='#'+CSS.escape(current.id);break}
          current=parent??current.getRootNode()?.host
        }
        return parts.join(' > ')
      }
      const forms=[...document.querySelectorAll('form')]
      return {total:nodes.length,formTotal:forms.length,forms:forms.slice(0,200).map(node=>({selector:selector(node),tag:'FORM',name:(node.getAttribute('aria-label')||node.id||'Form').slice(0,160),formMethod:(node.getAttribute('method')||'get').toLowerCase(),formAction:node.action,visible:node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})})),controls:nodes.slice(0,1000).map(node=>{
        const name=(node.getAttribute('aria-label')||node.labels?.[0]?.textContent||node.textContent||node.getAttribute('placeholder')||node.getAttribute('name')||'').trim().replace(/\s+/g,' ')
        const form=node.closest('form'),box=node.getBoundingClientRect()
        return {selector:selector(node),tag:node.tagName,name:name.slice(0,160),fullName:name.slice(0,500),href:node.href??null,role:node.getAttribute('role'),type:(node.getAttribute('type')||'').toLowerCase(),required:!!node.required,pattern:node.getAttribute('pattern'),min:node.getAttribute('min'),max:node.getAttribute('max'),maxLength:node.maxLength??-1,expanded:node.getAttribute('aria-expanded'),controls:node.getAttribute('aria-controls'),disabled:!!node.disabled||node.getAttribute('aria-disabled')==='true',visible:node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&box.width>2&&box.height>2,inForm:!!form,formMethod:(form?.getAttribute('method')||'get').toLowerCase()}
      })}
    })
    inventory.observe(page.url(),result)
    for(const control of result.controls)if(control.href)enqueue(control.href,page.url())
    for(const control of result.controls){const key=canonical(page.url())+'::'+control.selector;if(!countedControls.has(key)){countedControls.add(key);discovered++;inspected++}}
    if(currentScreen)currentScreen.observedDomControls=Math.max(currentScreen.observedDomControls??0,result.total)
    if(result.total>200)limited=true
    return result.controls.slice(0,200)
  }
  function classify(control) {
    if(control.disabled)return 'DISABLED_CONTROL'
    if(!control.visible)return 'HIDDEN_CONTROL'
    if(control.href){try{if(new URL(control.href).origin!==origin)return 'EXTERNAL_ORIGIN';if(!readOnlyUrl(control.href))return 'STATE_CHANGING_ACTION';return ''}catch{return 'INVALID_URL'}}
    if(control.type==='password'||/login|signin|sign in|register|התחבר|تسجيل|войти/i.test(control.fullName))return 'AUTH_REQUIRED'
    if(control.type==='file')return 'FILE_INPUT_REQUIRES_SCENARIO'
    if(unsafe.test(control.fullName))return 'STATE_CHANGING_ACTION'
    if(control.inForm&&(control.type==='submit'||control.tag==='BUTTON'&&control.type!=='button'))return 'FORM_SUBMISSION_REQUIRES_SCENARIO'
    return ''
  }
  async function checkFields(control,item) {
    const field=page.locator(control.selector)
    const original=await field.inputValue().catch(()=>null)
    const originalChecked=['checkbox','radio'].includes(control.type)?await field.isChecked().catch(()=>null):null
    const radioState=control.type==='radio'?await field.evaluateHandle(node=>[...document.querySelectorAll('input[type=radio]')].filter(item=>item.form===node.form&&item.name===node.name).map(node=>({node,checked:node.checked}))).catch(()=>null):null
    if(original===null){item.status='SKIP';item.reason='CONTROL_CHANGED';return}
    try{
      if(control.tag==='SELECT'||['checkbox','radio','range'].includes(control.type)){
        if(!available()||actions>=maxActions){item.status='SKIP';item.reason='EXPLORATION_BUDGET';limited=true;return}
        actions++;item.kind='VALIDATE';item.expected='CONTROL_VALUE_CHANGE'
        let confirmed=false,detail=''
        const tested=await run(item,async()=>{
          if(control.tag==='SELECT'){
            const option=await field.locator('option').evaluateAll(nodes=>nodes.find(node=>!node.disabled&&node.value!==node.parentElement.value)?.value??null)
            if(option===null){detail='NO_ALTERNATIVE_OPTION';return}
            await field.selectOption(option);confirmed=(await field.inputValue())===option;detail=confirmed?'SELECT_VALUE_CONFIRMED':'SELECT_VALUE_NOT_CHANGED'
          }else if(control.type==='checkbox'||control.type==='radio'){
            const before=await field.isChecked();await field.setChecked(control.type==='radio'?true:!before);confirmed=await field.isChecked()===(control.type==='radio'?true:!before);detail=confirmed?'CHECKED_STATE_CONFIRMED':'CHECKED_STATE_NOT_CHANGED'
          }else{
            const before=await field.inputValue();await field.press('ArrowRight');confirmed=(await field.inputValue())!==before
            if(!confirmed){await field.press('ArrowLeft');confirmed=(await field.inputValue())!==before}
            detail=confirmed?'RANGE_VALUE_CONFIRMED':'RANGE_VALUE_NOT_CHANGED'
          }
        },{validate:async()=>({outcome:confirmed?'PASS':detail==='NO_ALTERNATIVE_OPTION'?'SKIP':'FAIL',detail})})
        if(tested?.outcome==='FAIL')finding('FAIL','BROWSER_INTERACTION',currentScreen.url,control.selector,`${item.expected}; observed: ${tested.detail}`)
        return
      }
      if(!['INPUT','TEXTAREA'].includes(control.tag)||['color','date','time','datetime-local'].includes(control.type)){item.status='SKIP';item.reason='NO_DECLARED_VALIDATION';return}
      const constraints=[]
      if(control.required)constraints.push({value:'',code:'REQUIRED_EMPTY',check:node=>!node.checkValidity()&&node.validity.valueMissing})
      if(control.type==='email')constraints.push({value:'not-an-email',code:'EMAIL_INVALID',check:node=>!node.checkValidity()&&node.validity.typeMismatch})
      if(control.type==='url')constraints.push({value:'not a URL',code:'URL_INVALID',check:node=>!node.checkValidity()&&node.validity.typeMismatch})
      if(control.type==='number'&&control.min!==null&&Number.isFinite(Number(control.min)))constraints.push({value:String(Number(control.min)-1),code:'NUMBER_BELOW_MIN',check:node=>!node.checkValidity()&&node.validity.rangeUnderflow})
      if(!constraints.length){item.status='SKIP';item.reason='NO_DECLARED_VALIDATION';return}
      if(!available()||actions>=maxActions){item.status='SKIP';item.reason='EXPLORATION_BUDGET';limited=true;return}
      item.kind='VALIDATE';item.expected=constraints.map(value=>value.code).join(' + ')
      const measured=[];actions++
      const result=await run(item,async()=>{
        for(const constraint of constraints){await field.fill(constraint.value);measured.push({constraint:constraint.code,confirmed:await field.evaluate(constraint.check)})}
      },{validate:async()=>({outcome:measured.every(value=>value.confirmed)?'PASS':'FAIL',detail:JSON.stringify(measured)})})
      if(result?.outcome==='FAIL')finding('FAIL','BROWSER_VALIDATION',currentScreen.url,control.selector,`${item.expected}; observed: ${result.detail}`)
    } finally {
      if(radioState){await radioState.evaluate(states=>states.forEach(({node,checked})=>{if(node.isConnected)node.checked=checked})).catch(()=>{});await radioState.dispose()}
      if(control.tag==='SELECT')await field.selectOption(original).catch(()=>{})
      else if(originalChecked!==null)await field.evaluate((node,checked)=>{node.checked=checked},originalChecked).catch(()=>{})
      else if(control.type==='range')await field.evaluate((node,value)=>{node.value=value},original).catch(()=>{})
      else await field.fill(original).catch(()=>{})
    }
  }
  async function inspectPageFacts() {
    const defects=await page.evaluate(()=>{
      const result=[]
      for(const node of document.querySelectorAll('img')){
        const rect=node.getBoundingClientRect();if(rect.width<3||rect.height<3||!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
        const location=node.id?'#'+node.id:`img[src="${node.getAttribute('src')??''}"]`
        if(node.complete&&node.naturalWidth===0&&node.currentSrc)result.push({rule:'BROWSER_IMAGE',location,detail:node.currentSrc})
        if(!node.hasAttribute('alt'))result.push({rule:'IMAGE_ALT',location,detail:node.currentSrc||node.getAttribute('src')||''})
      }
      for(const node of document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea')){
        if(!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
        const named=!!(node.getAttribute('aria-label')?.trim()||[...(node.labels??[])].some(label=>label.textContent.trim())||node.getAttribute('aria-labelledby')?.split(/\s+/).some(id=>document.getElementById(id)?.textContent.trim()))
        if(!named)result.push({rule:'INPUT_LABEL',location:node.id?'#'+node.id:node.tagName.toLowerCase()+'[name="'+(node.name||'')+'"]',detail:'Rendered field has no accessible label'})
      }
      return result.slice(0,100)
    })
    for(const [index,defect] of defects.entries()){
      finding('FAIL',defect.rule,page.url(),defect.location,defect.detail)
      if(index<15){
        const item=addPlan('INSPECT',defect.rule,defect.location,defect.rule==='BROWSER_IMAGE'?'IMAGE_LOADS':'ACCESSIBLE_NAME',page.url())
        await run(item,async()=>{},{validate:async()=>({outcome:'FAIL',detail:defect.detail})})
      }
    }
  }
  while(queue.length&&available()){
    if(screens.length>=maxPages){limited=true;break}
    const target=queue.shift();if(visited.has(target.url))continue
    visited.add(target.url)
    await emit('DISCOVERING')
    let navigation=canonical(page.url())===target.url&&screens.length===0?opened:null
    const edge=(navigationEdges.get(target.url)??[]).find(value=>value.item.status==='PENDING')
    if(!navigation&&edge&&actions<maxActions){
      if(canonical(page.url())!==canonical(edge.item.page))await step('RESET',edge.item.page,()=>navigate(edge.item.page),{expected:`NAVIGATION_TARGET: ${edge.item.page}`})
      const link=page.locator(edge.control.selector)
      if(!await link.isVisible().catch(()=>false))for(const selector of edge.preparations??[]){
        const toggle=page.locator(selector)
        if(actions<maxActions&&await toggle.count()===1&&await toggle.isVisible().catch(()=>false)&&await toggle.getAttribute('aria-expanded')==='false'){actions++;await step('PREPARE',selector,()=>toggle.click({timeout:2500}),{expected:'ARIA_TOGGLE',selector,validate:async()=>({outcome:await toggle.getAttribute('aria-expanded')==='true'?'PASS':'WARN',detail:'NAVIGATION_CONTEXT_RESTORED'})})}
      }
      if(await link.count()===1&&await link.isVisible().catch(()=>false)&&await link.getAttribute('href')!==null){
        const unchanged=await link.evaluate((node,href)=>node.href===href,edge.control.href).catch(()=>false)
        if(unchanged&&actions<maxActions){
          actions++
          navigation=await run(edge.item,()=>link.click({timeout:3500}),{validate:async()=>({outcome:canonical(page.url())===target.url?'PASS':'WARN',detail:canonical(page.url())===target.url?'NAVIGATION_TARGET_CONFIRMED':'NAVIGATION_RESULT_UNVERIFIED'})})
        }else{edge.item.status='SKIP';edge.item.reason='CONTROL_CHANGED'}
      }else{edge.item.status='SKIP';edge.item.reason='CONTROL_CHANGED'}
    }
    if(!navigation||canonical(page.url())!==target.url)navigation=await step('OPEN',target.url,()=>navigate(target.url),{expected:`NAVIGATION_TARGET: ${target.url}`})
    currentScreen={id:`screen-${screens.length+1}`,url:page.url(),requestedUrl:target.url,discoveredFrom:target.source,title:await page.title().catch(()=>''),visitedAt:new Date().toISOString(),outcome:navigation?.outcome??'WARN',screenshot:await screenshot(),screenshotScope:'viewport',controls:0}
    screens.push(currentScreen)
    if(!/^https?:/.test(page.url())){
      limited=true;finding('SKIP','BROWSER_SCOPE',target.url,'navigation','Browser did not reach this page; no refresh or UI checks were claimed')
      continue
    }
    const refresh=addPlan('REFRESH',page.url(),'document',`PAGE_VISIBLE: ${page.url()}`,target.url)
    await run(refresh,()=>page.reload({waitUntil:'domcontentloaded'}))
    await inspectPageFacts()
    let candidates=await discover();currentScreen.controls=candidates.length
    const items=new Map()
    const collect=controls=>{
      for(const control of controls){
        const isField=['INPUT','SELECT','TEXTAREA'].includes(control.tag)&&!['submit','button'].includes(control.type)
        let ordinaryNavigation=false
        if(control.href&&control.expanded===null&&control.role!=='tab'){try{const hash=new URL(control.href).hash;ordinaryNavigation=!hash||/^#!?\//.test(hash)}catch{}}
        const kind=isField?'FIELD':ordinaryNavigation?'NAVIGATE':'CLICK'
        const reason=classify(control)
        const expected=isField?'DECLARED_INPUT_CONSTRAINTS':control.expanded!==null?'ARIA_TOGGLE':control.role==='tab'?'TAB_SELECTED':control.href?`NAVIGATION_TARGET: ${control.href}`:'OBSERVABLE_UI_EFFECT'
        const item=addPlan(kind,control.name||control.selector,control.selector,expected,target.url,reason?'SKIP':'PENDING',reason)
        if(!item)continue
        if(item.status==='SKIP'&&item.reason==='HIDDEN_CONTROL'&&!reason){item.status='PENDING';item.reason=''}
        items.set(item.id,{control,item})
        if(control.href&&!reason)enqueue(control.href,target.url)
        if(kind==='NAVIGATE'&&!reason&&item.status==='PENDING'){
          const destination=canonical(control.href)
          if(visited.has(destination)){item.status='SKIP';item.reason='DESTINATION_ALREADY_VISITED'}
          else{
            const edges=navigationEdges.get(destination)??[]
            if(!edges.some(edge=>edge.item.id===item.id))edges.push({item,control,preparations:controls.filter(value=>value.expanded==='true'&&!classify(value)).map(value=>value.selector)})
            navigationEdges.set(destination,edges)
          }
        }
        if(reason)finding('SKIP','BROWSER_ACTION',target.url,control.selector,`${reason}: ${control.name}`)
      }
    }
    collect(candidates)
    let pageActions=0
    while(available()&&actions<maxActions&&pageActions<40){
      const next=[...items.values()].filter(({item})=>item.status==='PENDING'&&item.kind!=='NAVIGATE').sort((a,b)=>Number(/guide|help|מדריך|עזרה/i.test(b.control.fullName))-Number(/guide|help|מדריך|עזרה/i.test(a.control.fullName)))[0]
      if(!next)break
      const {control,item}=next
      if(canonical(page.url())!==target.url){
        if(failedRestore.has(target.url))break
        const reset=await step('RESET',target.url,()=>navigate(target.url),{expected:`NAVIGATION_TARGET: ${target.url}`})
        if(!reset||reset.outcome==='FAIL'||reset.detail.startsWith('INCONCLUSIVE')){
          failedRestore.add(target.url);limited=true;finding('SKIP','BROWSER_SCOPE',target.url,'remaining interactions','Root page could not be restored; repeated failed resets were stopped');break
        }
      }
      const locator=page.locator(control.selector)
      if(await locator.count()!==1||!await locator.isVisible().catch(()=>false)){item.status='SKIP';item.reason='CONTROL_CHANGED';continue}
      const identityMatches=await locator.evaluate((node,original)=>{
        const name=(node.getAttribute('aria-label')||node.labels?.[0]?.textContent||node.textContent||node.getAttribute('placeholder')||node.getAttribute('name')||'').trim().replace(/\s+/g,' ').slice(0,160)
        return node.tagName===original.tag&&name===original.name&&(node.href??null)===original.href&&(node.getAttribute('type')||'').toLowerCase()===original.type
      },control).catch(()=>false)
      if(!identityMatches){item.status='SKIP';item.reason='CONTROL_CHANGED';continue}
      if(item.kind==='FIELD'){pageActions++;await checkFields(control,item);continue}
      const beforeExpanded=await locator.getAttribute('aria-expanded')
      const beforeSelected=await locator.getAttribute('aria-selected')
      const beforeText=await page.locator('body').innerText().catch(()=>'')
      const beforeDialogs=await page.locator('[role=dialog]:visible,dialog[open]').count()
      actions++;pageActions++
      const result=await run(item,()=>locator.click({timeout:3500}),{observe:true,validate:async()=>{
        if(beforeExpanded!==null){
          const after=await locator.getAttribute('aria-expanded').catch(()=>null)
          return {outcome:after!==null&&after!==beforeExpanded?'PASS':'FAIL',detail:after!==null&&after!==beforeExpanded?'ARIA_STATE_CONFIRMED':'ARIA_STATE_DID_NOT_CHANGE'}
        }
        if(control.role==='tab')return {outcome:await locator.getAttribute('aria-selected').catch(()=>null)==='true'?'PASS':'FAIL',detail:beforeSelected==='true'?'TAB_ALREADY_SELECTED':'TAB_SELECTION_CHECKED'}
        if(control.href){
          const expected=new URL(control.href,target.url)
          if(expected.hash&&!/^#!?\//.test(expected.hash)){
            const anchor=decodeURIComponent(expected.hash.slice(1))
            const exists=await page.evaluate(id=>!!(document.getElementById(id)||[...document.getElementsByName(id)].find(node=>node.tagName==='A')),anchor)
            if(!exists)return {outcome:'FAIL',detail:'ANCHOR_TARGET_MISSING'}
          }
          if(new URL(page.url()).href===expected.href)return {outcome:'PASS',detail:'NAVIGATION_TARGET_CONFIRMED'}
          return {outcome:'WARN',detail:'NAVIGATION_RESULT_UNVERIFIED'}
        }
        const afterText=await page.locator('body').innerText().catch(()=>'')
        const openedDialog=await page.locator('[role=dialog]:visible,dialog[open]').count()>beforeDialogs
        if(openedDialog)return {outcome:'PASS',detail:'DIALOG_OPENED'}
        if(/guide|help|מדריך|עזרה|دليل|руководство/i.test(control.fullName)&&afterText!==beforeText)return {outcome:'PASS',detail:'GUIDE_CONTENT_CHANGED'}
        return {outcome:'WARN',detail:afterText!==beforeText?'OBSERVABLE_CHANGE_UNVERIFIED':'NO_OBSERVABLE_CHANGE — requires a defined expected result'}
      }})
      if(readOnlyUrl(page.url())&&new URL(page.url()).origin===origin)enqueue(page.url(),target.url)
      if(result?.outcome==='FAIL')finding('FAIL','BROWSER_INTERACTION',target.url,control.selector,`${item.expected}; observed: ${result.detail}`)
      if(canonical(page.url())===target.url)collect(await discover())
    }
    if([...items.values()].some(({item})=>item.status==='PENDING'&&item.kind!=='NAVIGATE'))limited=true
    const mobile=addPlan('MOBILE',target.url,'viewport 390px','NO_HORIZONTAL_OVERFLOW',target.url)
    await page.setViewportSize({width:390,height:844})
    await run(mobile,async()=>{
      if(canonical(page.url())!==target.url)await navigate(target.url)
      if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))finding('WARN','BROWSER_LAYOUT',page.url(),'390px','Horizontal overflow observed')
    },{validate:async()=>({outcome:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)?'WARN':'PASS',detail:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)?'MOBILE_HORIZONTAL_OVERFLOW':'MOBILE_LAYOUT_CONFIRMED'})})
    currentScreen.mobileScreenshot=await screenshot()
    await page.setViewportSize({width:1280,height:800})
    await emit('SCREEN_COMPLETED')
  }
  if(queue.length||!available()||actions>=maxActions)limited=true
  for(const item of plan)if(item.status==='PENDING'||item.status==='RUNNING'){item.status='SKIP';item.reason=cancelled()?'CANCELLED':item.kind==='NAVIGATE'&&visited.has(canonical(item.expected.slice(18).trim()))?'DESTINATION_ALREADY_VISITED':'EXPLORATION_BUDGET'}
  const coverageInventory=inventory.finish({screens,plan,stopReason:cancelled()?'CANCELLED':!available()?'TIME_BUDGET':'EXPLORATION_BUDGET'})
  limited ||= coverageInventory.limits.length>0
  return {screens,executionPlan:plan,coverageInventory,unvisitedPages:queue.map(value=>value.url),coverage:{discoveredControls:discovered,inspectedControls:inspected,attemptedInteractions:actions,discoveredPages:queued.size,visitedPages:screens.length,plannedTests:plan.length,executedTests:plan.filter(item=>item.stepIndex!==null).length,notExecuted:plan.filter(item=>item.status==='SKIP').length},limited,budget:{maxPages,maxActions,timeBudgetSeconds:900},businessRulesVerified:false}
}
