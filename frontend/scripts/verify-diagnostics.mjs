import { browserOptions } from './browser-options.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile,writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { translations } from '../src/translations.ts'
const browser=await chromium.launch({...browserOptions()})
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
const errors=[];page.on('pageerror',e=>errors.push(e.message))
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173',siteId=990001
const when='2026-11-19T18:00:00Z'
const entry=id=>({id,state:'COMPLETED',mode:'BROWSER',url:'https://example.com/',startedAt:when,finishedAt:when,passed:5,failed:id===10?2:3,warnings:1,skipped:2,limited:true})
const scan=id=>({...entry(id),report:{mode:'BROWSER',url:'https://example.com/',finishedAt:when,pagesScanned:1,targetsChecked:4,passed:5,failed:id===10?2:3,warnings:1,skipped:2,errorPercent:28.57,limited:true,findings:[{outcome:'FAIL',rule:'HTTP',page:`https://example.com/${id===9?'old-evidence':'new-evidence'}`,location:'img#logo',detail:'HTTP 404'}],steps:[]}})
let entries=[entry(10),entry(9)],fail=false,reads=0
await page.route('**/api/**',route=>{
  assert.equal(route.request().method(),'GET','Diagnostics must not modify scanned systems')
  const path=new URL(route.request().url()).pathname
  if(path.endsWith('/history')){reads++;return route.fulfill(fail?{status:503,json:{}}:{json:entries})}
  if(path.endsWith('/comparison'))return route.fulfill({json:{hasBaseline:true,baselineId:9,newlyObserved:1,stillObserved:2,notObserved:3}})
  if(path.includes('/reports/'))return route.fulfill({json:scan(Number(path.split('/').at(-1)))})
  if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
  return route.fulfill({json:{id:siteId,name:'Diagnostics fixture',url:'https://example.com/',paused:false,status:'UP'}})
})
const translated=(key,lang)=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try {
  for(const file of ['DiagnosticsPage.tsx','remediation.ts']){
    const source=await readFile(new URL(`../src/${file}`,import.meta.url),'utf8')
    for(const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
  }
  await page.goto(`${base}/websites/${siteId}/diagnostics`,{waitUntil:'networkidle'})
  for(const lang of ['he','ar','en','ru']){
    await page.locator('.language-picker select').selectOption(lang)
    await page.getByRole('heading',{name:translated('דשבורד אבחון',lang),exact:true}).waitFor()
    assert.deepEqual(await page.locator('.metric-value').allTextContents(),['2','1','2','5'])
    await page.getByText(translated('ממצא שלא נצפה שוב אינו הוכחה לתיקון; היקף הסריקה והתוכן עשויים להשתנות.',lang)).waitFor()
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:1000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}: overflow`)
    }
    if(lang==='he')await page.screenshot({path:fileURLToPath(new URL('../../.tools/diagnostics-dashboard.png',import.meta.url)),fullPage:true})
  }
  await page.locator('.solution-toolbar select').nth(1).selectOption('9')
  await page.waitForFunction(()=>document.querySelector('.metric-value')?.textContent==='3')
  assert.ok(page.url().includes('scan=9'))
  await page.reload({waitUntil:'networkidle'})
  assert.equal(await page.locator('.metric-value').first().textContent(),'3')
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:translated('הורדת דוח','ru'),exact:true}).click()
  const file=await download
  assert.ok(file.suggestedFilename().includes('-9.html'))
  const target=fileURLToPath(new URL('../../.tools/diagnostics-archived-report.html',import.meta.url))
  await file.saveAs(target)
  const html=await readFile(target,'utf8')
  assert.ok(html.includes('old-evidence'));assert.ok(!html.includes('new-evidence'))
  await page.locator('.audit-controls').getByRole('link',{name:translated('פתרונות לממצאים','ru')}).click()
  await page.locator('.solution-card').first().waitFor()
  assert.ok(page.url().includes('audit=9'))
  assert.ok((await page.locator('.solutions-grid').innerText()).includes('old-evidence'))
  await page.goto(`${base}/websites/${siteId}/diagnostics`,{waitUntil:'networkidle'})
  const before=reads
  await page.waitForTimeout(10500)
  assert.ok(reads>before,'Visible dashboard must update automatically')
  fail=true
  await page.getByRole('button',{name:translated('רענון נתונים','ru'),exact:true}).click()
  await page.getByRole('alert').waitFor()
  fail=false
  await page.getByRole('button',{name:translated('ניסיון נוסף','ru'),exact:true}).click()
  await page.locator('.metric-value').first().waitFor()
  assert.deepEqual(errors,[])
  await writeFile(new URL('../../.tools/diagnostics-ui-verification.json',import.meta.url),JSON.stringify({status:'PASS',languages:4,widths:[320,390,1440],history:true,archivedDownload:true,pinnedSolutions:true,autoUpdates:true,retry:true,userDataWrites:0}))
  console.log('PASS: per-system diagnostics, scan history, pinned evidence and downloads, updates, comparisons, four languages and mobile')
}finally{await browser.close()}
