import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {translations} from '../src/translations.ts'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5180',site=990089
const report=JSON.parse(await readFile(new URL('../../.tools/system-explorer-fixture.json',import.meta.url),'utf8'))
assert.ok(report.coverageInventory?.summary.formsDiscovered>0)
const entry={id:10,state:'COMPLETED',mode:'BROWSER',url:report.url,startedAt:report.finishedAt,...Object.fromEntries(['finishedAt','passed','failed','warnings','skipped','limited'].map(key=>[key,report[key]]))}
const browser=await chromium.launch(browserOptions()),page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',route=>{
 assert.equal(route.request().method(),'GET','Coverage review must not mutate customer systems')
 const path=new URL(route.request().url()).pathname
 if(path.endsWith('/history'))return route.fulfill({json:[entry]})
 if(path.endsWith('/comparison'))return route.fulfill({json:{hasBaseline:false}})
 if(path.includes('/reports/'))return route.fulfill({json:{...entry,report}})
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path==='/api/audits/active')return route.fulfill({json:{running:false}})
 return route.fulfill({json:{id:site,name:'Coverage fixture',url:report.url,paused:false,status:'UP'}})
})
const tr=(key,lang)=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const match of (await readFile(new URL('../src/CoverageInventory.tsx',import.meta.url),'utf8')).matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
 await page.goto(`${base}/websites/${site}/diagnostics?scan=10`,{waitUntil:'networkidle'})
 for(const lang of ['he','ar','en','ru']){
  await page.locator('.language-picker select').selectOption(lang)
  await page.getByRole('button',{name:tr('ממצאים',lang),exact:true}).click()
  const dialog=page.locator('.audit-dialog[open]'),ledger=dialog.locator('.exploration-evidence details.panel').first()
  if(!await ledger.evaluate(node=>node.open))await ledger.locator(':scope > summary').click()
  assert.ok((await ledger.innerText()).includes(tr('הכיסוי מתייחס למה שהתגלה בלבד. ניסיון בדיקה אינו הוכחה שהרכיב תקין.',lang)))
  await ledger.getByLabel(tr('סוג רכיב',lang),{exact:true}).selectOption('FORM')
  assert.equal(await ledger.locator('tbody tr').count(),2)
  assert.ok((await ledger.innerText()).includes(tr('שליחת טופס דורשת נתוני בדיקה ותוצאה צפויה מוגדרת.',lang)))
  await ledger.getByLabel(tr('הצגת פערי כיסוי בלבד',lang),{exact:true}).check()
  assert.equal(await ledger.locator('tbody tr').count(),2)
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}`)}
  const downloading=page.waitForEvent('download');await dialog.getByRole('button',{name:tr('הורדת דוח',lang),exact:true}).click();const download=await downloading,path=fileURLToPath(new URL(`../../.tools/coverage-report-${lang}.html`,import.meta.url));await download.saveAs(path);const html=await readFile(path,'utf8');assert.ok(html.includes(tr('מפת גילוי וכיסוי',lang)));assert.ok(html.includes('FORM')||html.includes(tr('טופס',lang)));assert.ok(!html.includes('<script>'))
  if(lang==='he'){await ledger.scrollIntoViewIfNeeded();await ledger.screenshot({path:fileURLToPath(new URL('../../.tools/coverage-ui.png',import.meta.url))})}
  await page.keyboard.press('Escape')
 }
 assert.deepEqual(errors,[])
 console.log('PASS: real fixture coverage map, form filtering, coverage gaps, four languages, mobile widths and complete HTML export; no customer data writes')
}finally{await browser.close()}
