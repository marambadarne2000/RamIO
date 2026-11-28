import { browserOptions } from './browser-options.mjs'
import { stableSites } from './verification-helpers.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { translations } from '../src/translations.ts'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173'
const browser=await chromium.launch({...browserOptions()})
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
const errors=[];page.on('pageerror',error=>errors.push(error.message))
const before=await(await page.request.get(`${base}/api/websites`)).json()
let id
try {
  const source=await readFile(new URL('../src/AuditControls.tsx',import.meta.url),'utf8')
  for(const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g)) assert.ok(translations[match[2]],`Translation missing: ${match[2]}`)
  const name=`Audit QA ${Date.now()}`
  const created=await page.request.post(`${base}/api/websites`,{data:{name,url:`https://example.com/audit-qa-${Date.now()}`}})
  assert.equal(created.status(),201);id=(await created.json()).id
  await page.goto(`${base}/websites/${id}`,{waitUntil:'networkidle'})
  await page.locator('.language-picker select').selectOption('en')
  const row=page.locator('.audit-workspace')
  await row.getByRole('button',{name:'Detailed scan',exact:true}).click()
  const end=Date.now()+110000
  let audit
  do {
    audit=await(await page.request.get(`${base}/api/websites/${id}/audit`)).json()
    if(audit.state==='COMPLETED'||audit.state==='FAILED')break
    await new Promise(resolve=>setTimeout(resolve,1000))
  }while(Date.now()<end)
  assert.equal(audit.state,'COMPLETED');assert.ok(audit.report.findings.length)
  assert.equal(audit.report.failed,audit.report.findings.filter(f=>f.outcome==='FAIL').length)
  assert.equal(audit.report.errorPercent,audit.report.passed+audit.report.failed===0?null:Math.round(audit.report.failed*10000/(audit.report.passed+audit.report.failed))/100)
  await page.reload({waitUntil:'networkidle'})
  await row.getByRole('button',{name:'Download report',exact:true}).waitFor()
  const stored=await(await page.request.get(`${base}/api/websites/${id}/audit`)).json()
  assert.equal(stored.id,audit.id)
  // Deterministic broken-site report checks the UI, localization and safe downloadable HTML.
  const fixture={...audit,report:{...audit.report,assessment:undefined,pagesScanned:1,targetsChecked:2,passed:1,failed:1,warnings:1,skipped:1,errorPercent:50,findings:[
    {outcome:'PASS',rule:'HTTP',page:'https://example.com/',location:'document',detail:'HTTP 200'},
    {outcome:'FAIL',rule:'IMAGE_ALT',page:'https://example.com/',location:'img#broken',detail:'<script>window.reportInjection=true</script>'},
    {outcome:'WARN',rule:'UNAVAILABLE',page:'https://example.com/blocked',location:'a',detail:'HTTP 403'},
    {outcome:'SKIP',rule:'JAVASCRIPT',page:'https://example.com/',location:'script',detail:'Not executed'}]}}
  await page.route(`**/api/websites/${id}/audit`,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)}))
  for(const [language,findings,downloadLabel] of [['he','ממצאים','הורדת דוח'],['ar','النتائج','تنزيل التقرير'],['en','Findings','Download report'],['ru','Результаты','Скачать отчёт']]) {
    await page.locator('.language-picker select').selectOption(language)
    await page.reload({waitUntil:'networkidle'})
    await row.getByRole('button',{name:findings,exact:true}).click()
    const dialog=page.locator('.audit-dialog[open]')
    await dialog.waitFor()
    assert.ok((await dialog.innerText()).includes('img#broken'))
    await dialog.locator('.audit-filter select').selectOption('FAIL')
    assert.equal(await dialog.locator('tbody tr').count(),1)
    await dialog.locator('.audit-filter select').selectOption('ALL')
    assert.equal(await page.evaluate(()=>window.reportInjection),undefined)
    for(const width of [320,390,1440]) {
      await page.setViewportSize({width,height:1000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    }
    const downloading=page.waitForEvent('download')
    await dialog.getByRole('button',{name:downloadLabel,exact:true}).click()
    const download=await downloading
    const path=new URL(`../../.tools/audit-report-${language}.html`,import.meta.url)
    await download.saveAs(decodeURIComponent(path.pathname.replace(/^\/([A-Za-z]:)/,'$1')))
    const html=await readFile(path,'utf8')
    assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'))
    assert.ok(html.includes(`lang="${language}"`));assert.ok(html.includes('50%')||html.includes('٥٠%'))
    await page.keyboard.press('Escape')
  }
  await page.unroute(`**/api/websites/${id}/audit`)
  await page.reload({waitUntil:'networkidle'})
  assert.deepEqual(errors,[])
  const report={realAsyncScan:true,persistedAfterReload:true,localizedReports:4,downloadHtml:true,exactErrorDenominator:true,escapedUntrustedContent:true,responsiveDialogs:true,runtimeErrors:0}
  await writeFile(new URL('../../.tools/audit-browser-verification.json',import.meta.url),JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
} finally {
  if(id)assert.ok((await page.request.delete(`${base}/api/websites/${id}`)).ok())
  const after=await(await page.request.get(`${base}/api/websites`)).json()
  assert.deepEqual(stableSites(after),stableSites(before))
  await browser.close()
}
