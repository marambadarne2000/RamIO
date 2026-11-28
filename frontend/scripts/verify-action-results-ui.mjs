import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {translations} from '../src/translations.ts'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5180',site=990090
const report=JSON.parse(await readFile(new URL('../../.tools/action-results-fixture.json',import.meta.url),'utf8'))
let activeReport=report
const step=report.steps.find(s=>s.selector==='#errors'&&s.action==='CLICK');assert.equal(step.outcome,'WARN')
const entry={id:10,state:'COMPLETED',mode:'BROWSER',url:report.url,startedAt:report.finishedAt,...Object.fromEntries(['finishedAt','passed','failed','warnings','skipped','limited'].map(key=>[key,report[key]]))}
const browser=await chromium.launch(browserOptions()),page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',route=>{
 assert.equal(route.request().method(),'GET');const path=new URL(route.request().url()).pathname
 if(path.endsWith('/history'))return route.fulfill({json:[entry]})
 if(path.endsWith('/comparison'))return route.fulfill({json:{hasBaseline:false}})
 if(path.includes('/reports/'))return route.fulfill({json:{...entry,report:activeReport}})
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path==='/api/audits/active')return route.fulfill({json:{running:false}})
 return route.fulfill({json:{id:site,name:'Action evidence fixture',url:report.url,paused:false,status:'UP'}})
})
const tr=(key,lang)=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const file of ['ActionEvidence.tsx','StepEvidence.tsx'])for(const match of (await readFile(new URL('../src/'+file,import.meta.url),'utf8')).matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
 await page.goto(`${base}/websites/${site}/diagnostics?scan=10`,{waitUntil:'networkidle'})
 for(const lang of ['he','ar','en','ru']){
  await page.locator('.language-picker select').selectOption(lang)
  await page.getByRole('button',{name:tr('ממצאים',lang),exact:true}).click()
  const dialog=page.locator('.audit-dialog[open]'),evidence=dialog.locator(`[data-step="${step.index}"]`)
  if(!await evidence.evaluate(node=>node.open))await evidence.locator(':scope > summary').click()
  await evidence.getByText(tr('הבדיקה הושלמה עם תוצאה צפויה, אך נצפו שגיאות במהלך השלב.',lang),{exact:true}).waitFor()
  assert.ok((await evidence.innerText()).includes('HTTP 500'));assert.ok((await evidence.innerText()).includes('action-fixture-error'))
  await evidence.getByText(tr('האירועים נצפו במהלך השלב; סמיכות בזמן אינה מוכיחה שהפעולה גרמה להם.',lang),{exact:true}).waitFor()
  assert.equal(await evidence.locator('img').count(),2)
  const facts=evidence.locator('.step-evidence');assert.ok((await facts.innerText()).includes(tr('מצב aria-expanded יתחלף לאחר הפעלת הרכיב.',lang)));assert.ok((await facts.innerText()).includes(tr('השינוי במצב aria-expanded אומת.',lang)));assert.equal(await facts.getByText(tr('צילום נשמר.',lang),{exact:false}).count(),2)
  const advice=facts.locator('.step-guidance').first();if(!await advice.evaluate(node=>node.open))await advice.locator('summary').click();await advice.getByRole('heading',{name:tr('איך לוודא שהתיקון הצליח',lang),exact:true}).waitFor()
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
  const downloading=page.waitForEvent('download');await dialog.getByRole('button',{name:tr('הורדת דוח',lang),exact:true}).click();const download=await downloading,path=fileURLToPath(new URL(`../../.tools/action-report-${lang}.html`,import.meta.url));await download.saveAs(path);const html=await readFile(path,'utf8');assert.ok(html.includes(tr('הבדיקה הושלמה עם תוצאה צפויה, אך נצפו שגיאות במהלך השלב.',lang)));assert.ok(html.includes('HTTP 500'));assert.ok(html.includes('action-fixture-error'));assert.ok(html.includes(tr('הנחיות לפי ראיות השלב',lang)));assert.ok(html.includes(tr('איך לוודא שהתיקון הצליח',lang)))
  if(lang==='he'){const events=evidence.locator('.step-evidence');await events.scrollIntoViewIfNeeded();await events.screenshot({path:fileURLToPath(new URL('../../.tools/action-ui.png',import.meta.url))})}
  await page.keyboard.press('Escape')
 }
 const missing=JSON.parse(await readFile(new URL('../../.tools/missing-screenshot-fixture.json',import.meta.url),'utf8'))
 for(const lang of ['he','ar','en','ru']){
  await page.locator('.language-picker select').selectOption(lang)
  for(const legacy of [false,true]){
   activeReport=structuredClone(missing)
   if(legacy)for(const item of activeReport.steps)delete item.screenshotEvidence
   await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:tr('ממצאים',lang),exact:true}).click()
   const evidence=page.locator('.audit-dialog[open]').locator(`[data-step="${step.index}"]`);if(!await evidence.evaluate(node=>node.open))await evidence.locator(':scope > summary').click()
   assert.equal(await evidence.locator('img').count(),0)
   const text=await evidence.locator('.step-evidence').innerText();assert.ok(text.includes(tr(legacy?'צילום אינו זמין; סיבת ההיעדר לא תועדה בדוח המקורי.':'הדפדפן לא הצליח לשמור צילום בשלב הזה.',lang)))
   const downloading=page.waitForEvent('download');await page.locator('.audit-dialog[open]').getByRole('button',{name:tr('הורדת דוח',lang),exact:true}).click();const download=await downloading,path=fileURLToPath(new URL(`../../.tools/evidence-missing-${legacy?'legacy':'new'}-${lang}.html`,import.meta.url));await download.saveAs(path);const html=await readFile(path,'utf8');assert.ok(html.includes(tr(legacy?'צילום אינו זמין; סיבת ההיעדר לא תועדה בדוח המקורי.':'הדפדפן לא הצליח לשמור צילום בשלב הזה.',lang)))
   await page.keyboard.press('Escape')
  }
 }
 assert.deepEqual(errors,[]);console.log('PASS: expected result with errors, endpoint/JS evidence, causal caveat, screenshots and HTML export in four languages; no user data writes')
}finally{await browser.close()}
