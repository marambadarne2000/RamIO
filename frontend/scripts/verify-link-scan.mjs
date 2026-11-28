import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {translations} from '../src/translations.ts'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173'
const browser=await chromium.launch(browserOptions()),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
const errors=[];page.on('pageerror',error=>errors.push(error.message))
const report=JSON.parse(await readFile(new URL('../../.tools/system-explorer-fixture.json',import.meta.url),'utf8'))
// Simulate a capped network log while complete execution evidence is still available.
const originalFindingCount=report.findings.length
report.findings=report.findings.filter(f=>f.rule!=='BROWSER_IMAGE'&&!(f.rule==='BROWSER_STEP'&&f.location==='INSPECT :: BROWSER_IMAGE'))
report.truncatedFindings=originalFindingCount-report.findings.length
const website={id:990009,name:'System fixture',url:'https://system.fixture.example/',paused:false,status:'UP'}
let sites=[],created=0,started=0,stopped=0,state='RUNNING',busy=false,failStart=false
const scan=()=>({id:42,state,mode:'BROWSER',startedAt:new Date().toISOString(),progress:{stage:'DISCOVERING',page:website.url,pagesVisited:2,actionsAttempted:4,plannedActions:10},...(state==='COMPLETED'?{report}:{})})
await page.route('**/api/**',route=>{
 const req=route.request(),path=new URL(req.url()).pathname
 if(path==='/api/audits/active')return route.fulfill({json:{running:busy}})
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path==='/api/websites'&&req.method()==='GET')return route.fulfill({json:sites})
 if(path==='/api/websites'&&req.method()==='POST'){created++;assert.equal(req.postDataJSON().url,website.url);sites=[website];return route.fulfill({status:201,json:website})}
 if(path.endsWith('/browser/cancel')){assert.equal(new URL(req.url()).searchParams.get('reportId'),'42');stopped++;state='CANCELLED';return route.fulfill({json:{id:42,state}})}
 if(path.endsWith('/browser')&&req.method()==='POST'){started++;return route.fulfill(failStart?{status:503,json:{}}:{status:202,json:{id:42}})}
 if(path.endsWith('/history'))return route.fulfill({json:[{...scan(),report:undefined}]})
 if(path.endsWith('/comparison'))return route.fulfill({json:{hasBaseline:false}})
 if(path.includes('/reports/'))return route.fulfill({json:scan()})
 if(path===`/api/websites/${website.id}`)return route.fulfill({json:website})
 throw Error(`Unexpected API ${req.method()} ${path}`)
})
const tr=(key,lang='he')=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const file of ['SystemScanPage.tsx','ExplorationEvidence.tsx','AuditControls.tsx']){
  const source=await readFile(new URL(`../src/${file}`,import.meta.url),'utf8')
  for(const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation ${match[2]}`)
 }
 await page.goto(base+'/scan',{waitUntil:'networkidle'});await page.locator('.language-picker select').selectOption('he')
 for(const lang of ['he','ar','en','ru']){
  await page.locator('.language-picker select').selectOption(lang)
  await page.getByRole('heading',{name:tr('בדיקת מערכת מקישור',lang),exact:true}).waitFor()
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}`)}
 }
 await page.locator('.language-picker select').selectOption('he')
 await page.locator('#system-url').fill('https://user:password@example.com/')
 await page.locator('form button[type=submit]').click();await page.getByRole('alert').waitFor();assert.equal(created,0)
 await page.locator('#system-url').fill(website.url)
 await page.locator('form button[type=submit]').click();await page.waitForURL('**/diagnostics?scan=42')
 assert.equal(created,1);assert.equal(started,1)
 await page.locator('.live-discovery').waitFor();assert.match(await page.locator('.live-discovery').innerText(),/2.*4.*10/)
 await page.getByRole('button',{name:tr('עצירת הסריקה'),exact:true}).click()
 await page.getByText(tr('הסריקה בוטלה. לא הופק דוח מלא.'),{exact:true}).waitFor();assert.equal(stopped,1)
 failStart=true
 await page.goto(base+'/scan',{waitUntil:'networkidle'});await page.locator('#system-url').fill(website.url);await page.locator('form button[type=submit]').click()
 await page.getByRole('alert').waitFor();assert.equal(created,1,'Reuse saved URL without duplicates');assert.equal(started,2)
 await page.getByRole('link',{name:tr('פתיחת דשבורד המערכת'),exact:true}).waitFor()
 busy=true;await page.reload({waitUntil:'networkidle'});assert.ok(await page.locator('form button[type=submit]').isDisabled())
 busy=false;state='COMPLETED'
 await page.goto(`${base}/websites/${website.id}/diagnostics?scan=42`,{waitUntil:'networkidle'})
 await page.getByRole('button',{name:tr('ממצאים'),exact:true}).click()
 await page.locator('.exploration-evidence').waitFor();assert.equal(await page.locator('.screen-evidence-card').count(),4)
 await page.locator('.screen-evidence-card summary').first().click();await page.locator('.screen-evidence-card img').first().waitFor()
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`report/${width}`)}
 await page.screenshot({path:fileURLToPath(new URL('../../.tools/link-scan-report-ui.png',import.meta.url)),fullPage:true})
 const downloading=page.waitForEvent('download');await page.locator('dialog').getByRole('button',{name:tr('הורדת דוח'),exact:true}).click();const download=await downloading
 const file=fileURLToPath(new URL('../../.tools/link-scan-export.html',import.meta.url));await download.saveAs(file)
 const html=await readFile(file,'utf8');assert.ok(html.includes('#broken'));assert.ok(html.includes('test-plan')||html.includes('ARIA_STATE_DID_NOT_CHANGE'));assert.ok(html.includes('/projects'));assert.ok(html.includes('data:image/jpeg;base64,'));assert.ok(html.includes(tr('לפני הפעולה')),'Export must include component evidence before the action')
 await page.goto(`${base}/websites/${website.id}/solutions?mode=browser&audit=42&rule=BROWSER_IMAGE`,{waitUntil:'networkidle'})
 await page.getByRole('heading',{name:tr('תמונה שלא נטענה'),exact:true}).waitFor()
 assert.ok((await page.locator('.solutions-grid').innerText()).includes('#broken-image'),'Late measured failures must retain specific solutions even if omitted from the raw network log')
 assert.ok(page.url().includes('rule=BROWSER_IMAGE'))
 assert.deepEqual(errors,[])
 await writeFile(new URL('../../.tools/link-scan-ui-result.json',import.meta.url),JSON.stringify({status:'PASS',languages:4,widths:[320,390,1440],urlCreateAndReuse:true,cancel:true,liveProgress:true,busy:true,reportMap:true,downloadEvidence:true,userDataWrites:0}))
 console.log('PASS: URL-only entry, reuse, validation, busy/error recovery, scan progress and cancellation, screen map and execution plan, screenshots and HTML export, four languages and mobile')
}finally{await browser.close()}
