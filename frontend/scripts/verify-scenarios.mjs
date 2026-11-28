import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
import {translations} from '../src/translations.ts'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173',siteId=990077,when='2026-11-20T19:00:00Z'
const browser=await chromium.launch(browserOptions()),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[]
page.on('pageerror',error=>errors.push(error.message))
let revision=0,url='https://scenario.fixture.example/app',scenarios=[],writes=[],job=null,jobState='RUNNING',rejectRun=true
const entry=()=>({id:501,state:jobState,mode:'BROWSER',startedAt:when,finishedAt:when,scenarioName:job?.name,scenarioVersion:String(job?.version),passed:2,failed:0,warnings:0,skipped:0,limited:false})
function report(){const plan=job.steps.map((step,index)=>({id:`scenario-${index+1}`,kind:'SCENARIO',page:url,target:step.selector||step.expectedSelector,selector:step.selector||step.expectedSelector,expected:'USER_ASSERTION: '+JSON.stringify({type:step.expectation,selector:step.expectedSelector,value:step.expected,timeoutMs:step.timeoutMs}),status:'PASS',reason:'',stepIndex:index+2,observed:'USER_EXPECTATION_MET'}));return {mode:'BROWSER',scanKind:'SCENARIO',engineVersion:3,url,finishedAt:when,scenarioSnapshot:job,pagesScanned:1,targetsChecked:1,passed:2,failed:0,warnings:0,skipped:0,errorPercent:0,limited:false,findings:[],screens:[],executionPlan:plan,steps:plan.map(item=>({index:item.stepIndex,action:'CLICK',target:item.target,selector:item.selector,expected:item.expected,planId:item.id,outcome:'PASS',detail:'USER_EXPECTATION_MET',startedAt:when,beforeUrl:url,afterUrl:url,screenshot:null})),assessment:{version:1,summary:{DEFECT:0,WARNING:0,AUTH_REQUIRED:0,ACCESS_LIMITED:0,SCANNER_ERROR:0,NOT_CHECKED:0,PASS:2},issues:[],stepVerdicts:Object.fromEntries(plan.map(item=>[item.stepIndex,'PASS'])),planVerdicts:Object.fromEntries(plan.map(item=>[item.id,'PASS'])),scopeStatus:'CHECKED_SCOPE',siteHealthVerified:false}}}
await page.route('**/api/**',route=>{
 const req=route.request(),path=new URL(req.url()).pathname
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path==='/api/audits/active')return route.fulfill({json:{running:false}})
 if(path.endsWith('/scenarios/context'))return route.fulfill({json:{websiteUrl:url,targetRevision:revision,maxSteps:10,maxScenarios:20}})
 if(path.endsWith('/scenarios')&&req.method()==='GET')return route.fulfill({json:scenarios})
 if(path.endsWith('/scenarios')&&req.method()==='POST'){const input=req.postDataJSON();assert.equal(input.targetRevision,revision);writes.push({method:'POST',input});const saved={...input,id:91,version:1,stale:false};scenarios=[saved];return route.fulfill({status:201,json:saved})}
 if(path.endsWith('/scenarios/91')&&req.method()==='PATCH'){const input=req.postDataJSON();if(input.version!==scenarios[0].version)return route.fulfill({status:409,json:{code:'SCENARIO_CHANGED'}});assert.equal(input.targetRevision,revision);writes.push({method:'PATCH',input});scenarios=[{...input,id:91,version:input.version+1,stale:false}];return route.fulfill({json:scenarios[0]})}
 if(path.endsWith('/scenarios/91/run')){if(rejectRun){rejectRun=false;return route.fulfill({status:503,json:{}})}assert.equal(Number(new URL(req.url()).searchParams.get('version')),scenarios[0].version);job={...structuredClone(scenarios[0]),requirements:[{id:82,title:'Client panel requirement',description:'<script>literal acceptance</script>',version:3,taskPath:'/new',stepNumbers:[1]}]};writes.push({method:'RUN',version:job.version});return route.fulfill({status:202,json:{id:501,state:'RUNNING'}})}
 if(path.endsWith('/scenarios/91')&&req.method()==='DELETE'){assert.equal(Number(new URL(req.url()).searchParams.get('version')),scenarios[0].version);writes.push({method:'DELETE'});scenarios=[];return route.fulfill({status:204})}
 if(path.endsWith('/history'))return route.fulfill({json:job?[entry()]:[]})
 if(path.endsWith('/comparison'))return route.fulfill({json:{hasBaseline:false}})
 if(path.includes('/reports/'))return route.fulfill({json:{...entry(),scenarioRequest:job,progress:{stage:'SCENARIO',page:url,pagesVisited:1,actionsAttempted:1,plannedActions:2},...(jobState==='COMPLETED'?{report:report()}:{})}})
 if(path===`/api/websites/${siteId}`)return route.fulfill({json:{id:siteId,name:'Scenario fixture',url,paused:false,status:'UP'}})
 throw Error(`Unexpected API ${req.method()} ${path}`)
})
const tr=(key,lang='he')=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const file of ['ScenariosPage.tsx','scenario-types.ts'])for(const match of (await readFile(new URL('../src/'+file,import.meta.url),'utf8')).matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
 await page.goto(`${base}/websites/${siteId}/scenarios`,{waitUntil:'networkidle'})
 for(const lang of ['he','ar','en','ru']){await page.locator('.language-picker select').selectOption(lang);await page.getByRole('heading',{name:tr('תרחישי בדיקה',lang),exact:true}).waitFor();for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}`)}}
 await page.locator('.language-picker select').selectOption('he')
 await page.getByLabel('שם התרחיש',{exact:true}).fill('פתיחת פרטים');assert.equal(await page.getByLabel('נתיב התחלה באותו אתר',{exact:true}).inputValue(),'/app')
 const step0=page.locator('.scenario-step').nth(0)
 await step0.getByLabel('בורר הרכיב לפעולה',{exact:true}).fill('#show');await step0.getByLabel('בורר הרכיב לבדיקה',{exact:true}).fill('#modal')
 await page.getByRole('button',{name:'הוספת שלב',exact:true}).click();const step1=page.locator('.scenario-step').nth(1)
 await step1.getByLabel('פעולה',{exact:true}).selectOption('ASSERT');await step1.getByLabel('תוצאה צפויה',{exact:true}).selectOption('TEXT');await step1.getByLabel('בורר הרכיב לבדיקה',{exact:true}).fill('#modal');await step1.getByLabel('ערך צפוי',{exact:true}).fill('Ready')
 await step1.getByRole('button',{name:'הזזה למעלה',exact:true}).click();assert.equal(await step0.getByLabel('פעולה',{exact:true}).inputValue(),'ASSERT');await step0.getByRole('button',{name:'הזזה למטה',exact:true}).click()
 await page.getByRole('button',{name:'שמירת תרחיש',exact:true}).click();await page.locator('.scenario-card').waitFor();assert.equal(scenarios[0].steps.length,2);assert.equal(scenarios[0].steps[0].selector,'#show')
 await page.getByLabel('שם התרחיש',{exact:true}).fill('פרטים שנבדקו');await page.getByRole('button',{name:'שמירת תרחיש',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.scenario-card h3')?.textContent==='פרטים שנבדקו');assert.equal(scenarios[0].version,2)
 revision=1;url='https://scenario.fixture.example/new';scenarios[0].stale=true;await page.reload({waitUntil:'networkidle'});assert.ok(await page.locator('.scenario-card').getByRole('button',{name:'הרצת תרחיש',exact:true}).isDisabled())
 await page.locator('.scenario-card').getByRole('button',{name:'עריכה',exact:true}).click();await page.getByLabel('נתיב התחלה באותו אתר',{exact:true}).fill('/new');await page.getByRole('button',{name:'שמירת תרחיש',exact:true}).click();await page.getByText('התרחיש נשמר. ההרצה תשתמש בגרסה שנשמרה.',{exact:true}).waitFor();assert.equal(scenarios[0].version,3);assert.equal(scenarios[0].stale,false)
 scenarios[0].version=4;await page.getByRole('button',{name:'שמירת תרחיש',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(scenarios[0].version,4)
 await page.locator('.scenario-card').getByRole('button',{name:'עריכה',exact:true}).click();await page.getByRole('button',{name:'שמירת תרחיש',exact:true}).click();await page.getByText('התרחיש נשמר. ההרצה תשתמש בגרסה שנשמרה.',{exact:true}).waitFor();assert.equal(scenarios[0].version,5)
 await page.screenshot({path:fileURLToPath(new URL('../../.tools/scenarios-editor.png',import.meta.url)),fullPage:true})
 await page.locator('.scenario-card').getByRole('button',{name:'הרצת תרחיש',exact:true}).click();await page.getByRole('alert').waitFor();assert.ok(page.url().endsWith('/scenarios'))
 await page.locator('.scenario-card').getByRole('button',{name:'הרצת תרחיש',exact:true}).click();await page.waitForURL('**/diagnostics?scan=501');await page.locator('.live-discovery').waitFor();assert.ok((await page.locator('.audit-controls').innerText()).includes('תרחיש מוגדר'))
 scenarios[0].version=6;scenarios[0].name='External newer name';jobState='COMPLETED';await page.reload({waitUntil:'networkidle'})
 await page.getByRole('button',{name:'ממצאים',exact:true}).click();await page.locator('dialog[open] .test-plan-table').waitFor();await page.locator('dialog[open] .requirement-evidence').getByText('Client panel requirement',{exact:false}).waitFor();assert.ok((await page.locator('dialog[open] .test-plan-table').innerText()).includes('הרכיב מוצג'))
 const downloading=page.waitForEvent('download');await page.locator('dialog[open]').getByRole('button',{name:'הורדת דוח',exact:true}).click();const download=await downloading,path=fileURLToPath(new URL('../../.tools/scenario-archived-report.html',import.meta.url));await download.saveAs(path);const html=await readFile(path,'utf8');assert.ok(html.includes(job.name)&&html.includes('גרסה 5'));assert.ok(!html.includes('External newer name'));assert.ok(html.includes('Client panel requirement')&&html.includes('&lt;script&gt;literal acceptance&lt;/script&gt;'));assert.ok(!html.includes('<script>literal acceptance'))
 await page.goto(`${base}/websites/${siteId}/scenarios`,{waitUntil:'networkidle'});await page.locator('.scenario-card').getByRole('button',{name:'מחיקה',exact:true}).click();await page.getByRole('dialog',{name:'מחיקת תרחיש',exact:true}).getByRole('button',{name:'ביטול',exact:true}).click();assert.ok(!writes.some(value=>value.method==='DELETE'))
 await page.locator('.scenario-card').getByRole('button',{name:'מחיקה',exact:true}).click();await page.getByRole('dialog',{name:'מחיקת תרחיש',exact:true}).getByRole('button',{name:'אישור מחיקה',exact:true}).click();await page.getByText('עדיין אין תרחישים. הגדירי בדיקה ראשונה ושמרי אותה.',{exact:true}).waitFor();assert.equal(job.version,5)
 assert.deepEqual(errors,[])
 await writeFile(new URL('../../.tools/scenarios-ui-result.json',import.meta.url),JSON.stringify({status:'PASS',languages:4,widths:[320,390,1440],createEditReorder:true,versionConflicts:true,staleTargetReview:true,immutableRun:true,historyAndExport:true,confirmedDeletion:true,userDataWrites:0}))
 console.log('PASS: scenario editor in four languages, ordered expectations, target review, optimistic edits, busy recovery, immutable report version and confirmed deletion')
}finally{await browser.close()}
