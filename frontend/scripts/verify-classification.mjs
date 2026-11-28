import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {browserOptions} from './browser-options.mjs'
import {translations} from '../src/translations.ts'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173',siteId=990088
const when='2026-11-20T16:00:00Z',url='https://classification.fixture.example/'
const issue=(id,category,rule,location,detail,stepIndexes=[])=>({id,category,rule,page:url,location,detail,occurrences:stepIndexes.length||1,pages:[url],locations:id==='anchor'?['#edit1','#edit2']:[location],stepIndexes})
const assessment={version:1,summary:{DEFECT:1,WARNING:2,AUTH_REQUIRED:1,ACCESS_LIMITED:0,SCANNER_ERROR:1,NOT_CHECKED:4,PASS:1},scopeStatus:'PARTIAL',siteHealthVerified:false,issues:[issue('menu','DEFECT','BROWSER_INTERACTION','#menu','ARIA_TOGGLE; observed: ARIA_STATE_DID_NOT_CHANGE',[5]),issue('anchor','WARNING','BROWSER_INTERACTION','#edit1','ANCHOR_TARGET_MISSING',[1,2]),issue('label','WARNING','INPUT_LABEL','#email','Rendered field has no accessible label',[4]),issue('auth','AUTH_REQUIRED','HTTP','document','HTTP 401',[3]),issue('scanner','SCANNER_ERROR','BROWSER_NETWORK','request','Resource blocked or unavailable through validated network bridge')],stepVerdicts:{1:'WARNING',2:'WARNING',3:'AUTH_REQUIRED',4:'WARNING',5:'DEFECT',6:'PASS'},planVerdicts:{'test-1':'WARNING','test-2':'WARNING','test-3':'AUTH_REQUIRED','test-4':'WARNING','test-5':'DEFECT','test-6':'PASS'}}
const steps=Array.from({length:6},(_,n)=>({index:n+1,action:'CLICK',target:n===4?'Menu':'Control '+n,selector:n===4?'#menu':'#control'+n,startedAt:when,beforeUrl:url,afterUrl:url,outcome:n===5?'PASS':'FAIL',detail:n===4?'ARIA_STATE_DID_NOT_CHANGE':n===2?'HTTP 401':'ANCHOR_TARGET_MISSING',screenshot:null}))
const report={mode:'BROWSER',engineVersion:3,url,finishedAt:when,pagesScanned:1,targetsChecked:10,passed:135,failed:44,warnings:1508,skipped:1578,limited:true,errorPercent:24.58,assessment,findings:[{outcome:'FAIL',rule:'HTTP',page:url,location:'document',detail:'HTTP 401'}],steps,screens:[{id:'screen-1',url,requestedUrl:url,title:'Fixture',discoveredFrom:url,screenshot:null,outcome:'PASS',controls:6}],executionPlan:steps.map(step=>({id:'test-'+step.index,kind:'CLICK',page:url,target:step.target,selector:step.selector,expected:'ARIA_TOGGLE',status:step.outcome,reason:'',observed:step.detail,stepIndex:step.index}))}
const audit={id:36,state:'COMPLETED',mode:'BROWSER',startedAt:when,report}
const browser=await chromium.launch(browserOptions()),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[]
page.on('pageerror',error=>errors.push(error.message))
await page.route('**/api/**',route=>{
 assert.equal(route.request().method(),'GET','Reviewing classified evidence must not change user data')
 const path=new URL(route.request().url()).pathname
 if(path.endsWith('/history'))return route.fulfill({json:[{id:36,state:'COMPLETED',mode:'BROWSER',startedAt:when,finishedAt:when,failed:44,warnings:1508,skipped:1578,passed:135,limited:true,assessment}]})
 if(path.endsWith('/comparison'))return route.fulfill({json:{hasBaseline:true,baselineId:34,scope:'CONFIRMED_DEFECTS',newlyObserved:0,stillObserved:1,notObserved:0}})
 if(path.includes('/reports/')||path.endsWith('/audit/browser'))return route.fulfill({json:audit})
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 return route.fulfill({json:{id:siteId,name:'Classification fixture',url,paused:false,status:'UP'}})
})
const tr=(key,lang='he')=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const name of ['assessment.ts','AssessmentView.tsx','classified-report-html.ts','remediation.ts'])for(const match of (await readFile(new URL('../src/'+name,import.meta.url),'utf8')).matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
 await page.goto(`${base}/websites/${siteId}/diagnostics?scan=36`,{waitUntil:'networkidle'})
 for(const lang of ['he','ar','en','ru']){
  await page.locator('.language-picker select').selectOption(lang)
  assert.deepEqual(await page.locator('main > .metric-grid .metric-value').allTextContents(),['1','2','4','1'],'Primary metrics must use deduplicated evidence, not raw counters')
  await page.getByRole('heading',{name:tr('השוואת תקלות מאומתות',lang),exact:true}).waitFor()
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}`)}
  await page.getByRole('button',{name:tr('ממצאים',lang),exact:true}).click()
  const dialog=page.locator('dialog[open]')
  await dialog.locator('.audit-filter select').first().selectOption('AUTH_REQUIRED')
  const row=dialog.locator('.table-scroll').first().locator('tbody tr');assert.equal(await row.count(),1);assert.ok((await row.innerText()).includes('401'));assert.ok((await row.innerText()).includes(tr('נדרשת התחברות',lang)))
  await dialog.locator('.audit-filter select').first().selectOption('DEFECT');assert.equal(await row.count(),1);assert.ok((await row.innerText()).includes('#menu'))
  await row.locator('details summary').click();await row.getByRole('button',{name:tr('ראיה בשלב {0}',lang).replace('{0}','5')}).click()
  assert.equal(await dialog.locator('[data-step="5"]').getAttribute('open'),'')
  if(!await dialog.locator('.original-observations').evaluate(node=>node.open))await dialog.locator('.original-observations summary').click();assert.ok((await dialog.locator('.original-observations').innerText()).includes('44'),lang+': '+await dialog.locator('.original-observations').innerText())
  const downloading=page.waitForEvent('download');await dialog.getByRole('button',{name:tr('הורדת דוח',lang),exact:true}).click();const download=await downloading
  const path=fileURLToPath(new URL(`../../.tools/classified-report-${lang}.html`,import.meta.url));await download.saveAs(path)
  const html=await readFile(path,'utf8');assert.ok(html.includes(tr('תקלות מאומתות',lang)));assert.ok(html.includes(tr('יומן המדידות המקורי',lang)));assert.ok(!html.includes('44 / 179'));assert.ok(html.includes('#edit2'));assert.ok(html.includes('HTTP 401'))
  await page.keyboard.press('Escape')
 }
 await page.locator('.language-picker select').selectOption('he')
 await page.goto(`${base}/websites/${siteId}/solutions?mode=browser&audit=36&rule=HTTP`,{waitUntil:'networkidle'})
 await page.getByRole('heading',{name:'נדרשת התחברות',exact:true}).waitFor()
 assert.ok((await page.locator('.solution-card').innerText()).includes('אין בכך הוכחה לתקלה באתר'))
 for(const lang of ['he','ar','en','ru']){
  await page.locator('.language-picker select').selectOption(lang)
  for(const [category,detail,explanation] of [
   ['SCANNER_ERROR','EVIDENCE_MISMATCH: wrong step','השלב המתועד אינו תואם לבדיקה או לרכיב שבתוכנית. אין ראיה מספקת לתקלה באתר.'],
   ['AUTH_REQUIRED','AUTH_REQUIRED','הבדיקה הגיעה לאזור מוגן או חסרו לה פרטי התחברות. אין בכך הוכחה לתקלה באתר.'],
   ['WARNING','EXPECTATION_MET_WITH_DIAGNOSTICS','הציפייה התקיימה, אך נצפו שגיאות בזמן השלב. אין להסיק שהפעולה עצמה נכשלה.']
  ]){
   assessment.issues=[issue('context',category,'SCENARIO_ASSERTION','#context',detail)]
   await page.goto(`${base}/websites/${siteId}/solutions?mode=browser&audit=36&rule=SCENARIO_ASSERTION`,{waitUntil:'networkidle'})
   await page.getByText(tr(explanation,lang),{exact:true}).waitFor()
   assert.ok(page.url().includes('rule=SCENARIO_ASSERTION'),'A classified-only rule must remain selectable even when absent from raw findings')
   assert.ok(!(await page.locator('.solution-card').innerText()).includes(tr('ציפייה מוגדרת לא התקיימה',lang)))
  }
 }
 assert.deepEqual(errors,[])
 await writeFile(new URL('../../.tools/classification-ui-result.json',import.meta.url),JSON.stringify({status:'PASS',languages:4,widths:[320,390,1440],deduplicatedMetrics:true,separateCategories:true,rawPreserved:true,htmlExport:true,linkedEvidence:true,contextualSolutions:true,userDataWrites:0}))
 console.log('PASS: classified metrics and history, category filters, linked evidence, original logs, HTML reports and auth-specific guidance in four languages')
}finally{await browser.close()}
