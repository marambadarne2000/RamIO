/** Execute declared public UI expectations. Dependencies stop after the first inconclusive or failed step. */
export async function runScenario({page,config,navigate,step,screenshot,progress,cancelled,blocked,deadline,unsafe,settleOrigin}){
 const snapshot=config.scenario,testMode=snapshot.profile?.mode==='TEST_ENVIRONMENT';let origin=new URL(config.url).origin;const start=new URL(snapshot.startPath,origin)
 const resolve=value=>typeof value==='string'?value.replace(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g,(_,name)=>{if(!Object.hasOwn(config.secrets??{},name))throw Error('Missing ephemeral test variable: '+name);return config.secrets[name]}):value
 if(start.origin!==origin)throw Error('Scenario start must use the saved origin')
 const plan=snapshot.steps.map((value,index)=>({id:`scenario-${index+1}`,kind:'SCENARIO',page:start.href,target:value.selector||value.expectedSelector||value.expected||value.action,selector:value.selector||value.expectedSelector||'document',expected:'USER_ASSERTION: '+JSON.stringify({type:value.expectation,selector:value.expectedSelector,value:value.expected,timeoutMs:value.timeoutMs}),status:'PENDING',reason:'',stepIndex:null,observed:'',definition:value}))
 const screens=[],known=new Set();let actions=0,limited=false,stopped=false
 async function capture(){if(!/^https?:/.test(page.url())||new URL(page.url()).origin!==origin||known.has(page.url()))return;known.add(page.url());screens.push({id:'scenario-screen-'+(screens.length+1),url:page.url(),requestedUrl:page.url(),title:await page.title(),discoveredFrom:start.href,visitedAt:new Date().toISOString(),outcome:'PASS',screenshot:await screenshot(),controls:0})}
 const opening=await step('OPEN',start.href,()=>navigate(start.href),{expected:'PAGE_VISIBLE: '+start.href})
 settleOrigin()
 const actualStart=new URL(page.url())
 if(start.protocol==='http:'&&actualStart.protocol==='https:'&&start.hostname===actualStart.hostname)origin=actualStart.origin
 if(!opening||opening.outcome!=='PASS'||new URL(page.url()).origin!==origin){limited=true;stopped=true}
 await capture()
 async function observe(definition){
  if(definition.expectation==='URL')return {matches:new URL(page.url()).href===new URL(definition.expected,origin).href,actual:page.url()}
  const locator=page.locator(definition.expectedSelector),count=await locator.count()
  const visible=async()=>locator.evaluate(node=>{const bounds=node.getBoundingClientRect();return node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&bounds.width>0&&bounds.height>0})
  if(count>1)return {ambiguous:true,actual:`${count} matching elements`}
  if(definition.expectation==='HIDDEN')return {matches:count===0||!await visible(),actual:count?'visible='+await visible():'not present'}
  if(!count)return {matches:false,actual:'not present'}
  switch(definition.expectation){
   case 'VISIBLE':return {matches:await visible(),actual:'visible='+await visible()}
   case 'TEXT':{const text=await locator.innerText(),displayed=await visible();return {matches:displayed&&text.includes(definition.expected),actual:{visible:displayed,text:text.slice(0,1000)}}}
   case 'VALUE':{const actual=await locator.inputValue();return {matches:actual===definition.expected,actual:actual.slice(0,200)}}
   case 'EXPANDED':case 'COLLAPSED':{const actual=await locator.getAttribute('aria-expanded');return {matches:actual===(definition.expectation==='EXPANDED'?'true':'false'),actual}}
   case 'CHECKED':case 'UNCHECKED':{const actual=await locator.isChecked();return {matches:actual===(definition.expectation==='CHECKED'),actual}}
   default:return {ambiguous:true,actual:'Unsupported expectation'}
  }
 }
 for(const item of plan){
  if(stopped||cancelled()||Date.now()>deadline-1500){item.status='SKIP';item.reason=cancelled()?'CANCELLED':stopped?'PREVIOUS_STEP_NOT_PASSED':'TIME_BUDGET';limited=true;continue}
  const definition=testMode?{...item.definition,expected:resolve(item.definition.expected)}:item.definition;item.page=page.url();let skip='',actual=null;const blockedBefore=blocked()
  await progress({stage:'SCENARIO',page:page.url(),pagesVisited:screens.length,actionsAttempted:actions,plannedActions:plan.length})
  const result=await step(definition.action,item.target,async()=>{
   if(new URL(page.url()).origin!==origin){skip='SCENARIO_OUTSIDE_SCOPE';return}
   if(definition.action==='ASSERT')return
   const target=page.locator(definition.selector)
   if(await target.count()!==1){skip='SCENARIO_SELECTOR_NOT_UNIQUE';return}
   const properties=await target.evaluate(node=>({tag:node.tagName,type:(node.getAttribute('type')||'').toLowerCase(),name:node.getAttribute('aria-label')||node.textContent||'',href:node.href??null,form:!!node.closest('form'),password:node.matches('input[type=password],input[type=file],input[type=hidden]')}))
   if(properties.href&&new URL(properties.href,page.url()).origin!==origin){skip='SCENARIO_OUTSIDE_SCOPE';return}
   if(properties.type==='file'||properties.type==='hidden'||!testMode&&(properties.password||unsafe.test(properties.name)||(definition.action==='CLICK'&&properties.form&&(properties.type==='submit'||properties.tag==='BUTTON'&&properties.type!=='button')))){skip='WRITE_ACTION_REQUIRES_AUTHORIZED_PROFILE';return}
   actions++
   if(definition.action==='FILL')await target.fill(testMode?resolve(definition.value):definition.value,{timeout:3500})
   else await target.click({timeout:3500})
  },{selector:definition.action==='ASSERT'?definition.expectedSelector:definition.selector,afterSelector:definition.expectedSelector,expected:item.expected,planId:item.id,validate:async()=>{
   if(skip)return {outcome:'SKIP',detail:skip}
   const until=Math.min(deadline-1000,Date.now()+(definition.timeoutMs??3000))
   do{actual=await observe(definition);if(actual.matches||actual.ambiguous||blocked()>blockedBefore)break;await page.waitForTimeout(100)}while(Date.now()<until&&!cancelled())
   if(cancelled())return {outcome:'SKIP',detail:'CANCELLED'}
   // A matching observation needs no network action. Background requests must not
   // invalidate direct evidence that an already-rendered element meets the contract.
   if(blocked()>blockedBefore&&!(definition.action==='ASSERT'&&actual.matches))return {outcome:'SKIP',detail:'SCENARIO_ACCESS_BLOCKED'}
   if(actual.ambiguous)return {outcome:'WARN',detail:'INCONCLUSIVE: SCENARIO_EXPECTATION_SELECTOR_NOT_UNIQUE'}
   return {outcome:actual.matches?'PASS':'FAIL',detail:(actual.matches?'USER_EXPECTATION_MET: ':'USER_EXPECTATION_NOT_MET: ')+JSON.stringify({type:definition.expectation,selector:definition.expectedSelector,expected:definition.expected??null,actual:actual.actual})}
  }})
  item.status=result?.outcome??'SKIP';item.observed=result?.detail??'TIME_BUDGET';item.stepIndex=result?.index??null
  if(item.status!=='PASS')stopped=true
  if(item.status==='SKIP'||item.status==='WARN')limited=true
  await capture()
 }
 return {scanKind:'SCENARIO',scenarioSnapshot:snapshot,screens,executionPlan:plan.map(({definition,...item})=>item),unvisitedPages:[],coverage:{discoveredControls:0,inspectedControls:0,attemptedInteractions:actions,visitedPages:screens.length,plannedTests:plan.length,executedTests:plan.filter(item=>item.stepIndex!==null).length,notExecuted:plan.filter(item=>item.status==='SKIP').length},budget:{maxPages:11,maxActions:10,timeBudgetSeconds:240},limited,businessRulesVerified:false}
}
