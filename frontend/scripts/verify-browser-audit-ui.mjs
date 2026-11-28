import { browserOptions } from './browser-options.mjs'
import { stableSites } from './verification-helpers.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { translations } from '../src/translations.ts'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173'
const browser=await chromium.launch({...browserOptions()})
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
const errors=[];page.on('pageerror',error=>errors.push(error.message))
let id
const before=await(await page.request.get(`${base}/api/websites`)).json()
try {
  const source=await readFile(new URL('../src/AuditControls.tsx',import.meta.url),'utf8')
  for(const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g)) assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
  const name=`Browser QA ${Date.now()}`
  const created=await page.request.post(`${base}/api/websites`,{data:{name,url:`https://example.com/browser-qa-${Date.now()}`}})
  assert.equal(created.status(),201);id=(await created.json()).id
  await page.goto(`${base}/websites/${id}`,{waitUntil:'networkidle'})
  await page.locator('.language-picker select').selectOption('en')
  const row=page.locator('.audit-workspace')
  const controls=row.locator('.audit-controls').nth(1)
  await controls.getByRole('button',{name:'Browser functional test',exact:true}).click()
  let audit
  const end=Date.now()+150000
  do {
    audit=await(await page.request.get(`${base}/api/websites/${id}/audit/browser`)).json()
    if(audit.state==='COMPLETED'||audit.state==='FAILED')break
    await new Promise(resolve=>setTimeout(resolve,1000))
  }while(Date.now()<end)
  assert.equal(audit.state,'COMPLETED');assert.equal(audit.report.mode,'BROWSER')
  assert.ok(audit.report.steps.length>0)
  if(audit.report.pagesScanned>0)assert.ok(audit.report.steps.some(step=>step.action==='REFRESH'))
  else{assert.ok(audit.report.limited);assert.ok(!audit.report.steps.some(step=>step.action==='REFRESH'))}
  const staticAudit=await(await page.request.get(`${base}/api/websites/${id}/audit`)).json()
  assert.equal(staticAudit.state,'NOT_STARTED','Browser reports must not overwrite HTML reports')
  await page.reload({waitUntil:'networkidle'})
  await controls.getByRole('button',{name:'Findings',exact:true}).waitFor()
  assert.equal((await(await page.request.get(`${base}/api/websites/${id}/audit/browser`)).json()).id,audit.id)
  const realFixture=JSON.parse(await readFile(new URL('../../.tools/browser-worker-fixture-report.json',import.meta.url),'utf8'))
  await page.route(`**/api/websites/${id}/audit/browser`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...audit,report:realFixture})}))
  for(const [code,findings,downloadLabel] of [['he','ממצאים','הורדת דוח'],['ar','النتائج','تنزيل التقرير'],['en','Findings','Download report'],['ru','Результаты','Скачать отчёт']]) {
    await page.locator('.language-picker select').selectOption(code)
    await page.reload({waitUntil:'networkidle'})
    await controls.getByRole('button',{name:findings,exact:true}).click()
    const dialog=page.locator('.audit-dialog[open]')
    await dialog.locator('.browser-steps').waitFor()
    assert.ok(await dialog.locator('.browser-steps details').count()>=4)
    await dialog.locator('.browser-steps summary').first().click()
    await dialog.locator('.browser-steps img').first().waitFor()
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:1000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    }
    if(code==='he')await page.screenshot({path:fileURLToPath(new URL('../../.tools/browser-audit-ui.png',import.meta.url)),fullPage:true})
    const downloading=page.waitForEvent('download')
    await dialog.getByRole('button',{name:downloadLabel,exact:true}).click()
    const download=await downloading
    const target=new URL(`../../.tools/browser-report-${code}.html`,import.meta.url)
    await download.saveAs(fileURLToPath(target))
    const html=await readFile(target,'utf8')
    assert.ok(html.includes('break-before:page'),'Downloaded report must include a separate solutions section')
    assert.ok(html.includes('data:image/jpeg;base64,'))
    assert.ok(!html.includes('<script>'))
    assert.ok(html.includes('Menu'))
    assert.ok(html.includes(`lang="${code}"`))
    await page.keyboard.press('Escape')
  }
  assert.deepEqual(errors,[])
  const report={realBrowserJobThroughRamio:true,genericPerWebsiteAction:true,refreshTimeline:true,storedAfterReload:true,separateReportModes:true,fourLanguageDownloads:true,inlineScreenshots:true,responsive:true,runtimeErrors:0}
  await writeFile(new URL('../../.tools/browser-audit-ui-verification.json',import.meta.url),JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
}finally{
  if(id)assert.ok((await page.request.delete(`${base}/api/websites/${id}`)).ok())
  assert.deepEqual(stableSites(await(await page.request.get(`${base}/api/websites`)).json()),stableSites(before))
  await browser.close()
}
