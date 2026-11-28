/** Bounded discovery ledger. Observing an element never claims that it was tested. */
export function createCoverageInventory({origin,readOnlyUrl,maxEntries=5000,maxPages=1000}){
 const elements=new Map(),pages=new Map(),limits=new Set()
 const canonical=value=>{const url=new URL(value);if(!/^#!?\//.test(url.hash))url.hash='';return url.href}
 function discoverPage(value,source){
  let url;try{url=canonical(new URL(value,source).href)}catch{return}
  if(pages.has(url))return
  if(pages.size>=maxPages){limits.add('PAGE_INVENTORY_LIMIT');return}
  let reason=''
  if(!/^https?:/.test(url))reason='UNSUPPORTED_PROTOCOL'
  else if(new URL(url).origin!==origin)reason='EXTERNAL_ORIGIN'
  else if(!readOnlyUrl(url))reason='STATE_CHANGING_ACTION'
  else if(/\.(?:pdf|zip|docx?|xlsx?|png|jpe?g|gif|svg|webp|mp[34])(?:\?|$)/i.test(url))reason='NON_PAGE_RESOURCE'
  pages.set(url,{url,discoveredFrom:source,status:'NOT_CHECKED',reason})
 }
 function observe(page,result){
  discoverPage(page,page)
  if(result.total>result.controls.length||result.formTotal>result.forms.length)limits.add('DOM_INVENTORY_LIMIT')
  for(const control of [...result.controls,...result.forms]){
   const key=canonical(page)+'::'+control.selector
   if(!elements.has(key)&&elements.size>=maxEntries){limits.add('ELEMENT_INVENTORY_LIMIT');continue}
   const prior=elements.get(key)
   elements.set(key,{page,selector:control.selector,type:control.tag==='FORM'?'FORM':control.href?'LINK':['INPUT','SELECT','TEXTAREA'].includes(control.tag)?'FIELD':'CONTROL',name:control.name,href:control.href??null,method:control.formMethod??null,action:control.formAction??null,visible:control.visible,disabled:!!control.disabled,observations:(prior?.observations??0)+1})
   if(control.href)discoverPage(control.href,page)
  }
 }
 function finish({screens,plan,stopReason}){
  const testsByElement=new Map()
  for(const item of plan){const key=canonical(item.page)+'::'+item.selector;const tests=testsByElement.get(key)??[];tests.push(item);testsByElement.set(key,tests)}
  const pageRows=[...pages.values()].map(entry=>{
   const screen=screens.find(item=>canonical(item.requestedUrl||item.url)===entry.url)
   if(!screen)return {...entry,reason:entry.reason||stopReason}
   const reached=canonical(screen.url)===entry.url
   return {...entry,status:reached&&screen.outcome==='PASS'?'VISITED':'ATTEMPTED',reason:reached?(screen.outcome==='PASS'?'': 'PAGE_OPEN_UNVERIFIED'):'NAVIGATION_TARGET_NOT_REACHED',screenId:screen.id}
  })
  const rows=[...elements.values()].map(entry=>{
   const tests=testsByElement.get(canonical(entry.page)+'::'+entry.selector)??[]
   const executed=tests.filter(item=>item.stepIndex!==null&&item.stepIndex!==undefined)
   const reasons=[...new Set(tests.filter(item=>!executed.includes(item)).map(item=>item.reason||stopReason))]
   if(!tests.length)reasons.push(entry.type==='FORM'?'FORM_SUBMISSION_REQUIRES_SCENARIO':entry.disabled?'DISABLED_CONTROL':!entry.visible?'HIDDEN_CONTROL':'DISCOVERY_ONLY')
   return {...entry,status:executed.length?'ATTEMPTED':'NOT_CHECKED',planIds:tests.map(item=>item.id),stepIndexes:executed.map(item=>item.stepIndex),reasons}
  })
  return {version:1,scope:'DISCOVERED_PUBLIC_UI',wholeSystemVerified:false,pages:pageRows,elements:rows,limits:[...limits],summary:{pagesDiscovered:pageRows.length,pagesVisited:pageRows.filter(item=>item.status==='VISITED').length,pagesNotChecked:pageRows.filter(item=>item.status==='NOT_CHECKED').length,elementsDiscovered:rows.length,elementsAttempted:rows.filter(item=>item.status==='ATTEMPTED').length,elementsNotChecked:rows.filter(item=>item.status==='NOT_CHECKED').length,formsDiscovered:rows.filter(item=>item.type==='FORM').length}}
 }
 return {observe,discoverPage,finish}
}
