import { browserOptions } from './browser-options.mjs'
import assert from 'node:assert/strict'
import { writeFile,readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { translations } from '../src/translations.ts'
const browser=await chromium.launch({...browserOptions()})
const page=await browser.newPage({viewport:{width:1440,height:1000}})
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173'
const now=Date.now(),id=990001
const items=Array.from({length:47},(_,i)=>({id:1047-i,checkedAt:new Date(now-i*60000-1000).toISOString(),status:i%3===0?'DOWN':'UP',httpStatus:i%3===0?(i%2?500:null):200,responseTimeMs:i%3===0&&i%2===0?null:120+i,attemptDurationMs:i%3===0&&i%2===0?5000:150+i,errorType:i%3===0&&i%2===0?'TIMEOUT':null,trigger:i%2?'SCHEDULED':'MANUAL'}))
const samples=items.filter(i=>i.responseTimeMs!==null)
const summary={totalChecks:47,successfulChecks:items.filter(i=>i.status==='UP').length,redirectChecks:0,failedChecks:items.filter(i=>i.status==='DOWN').length,networkFailures:items.filter(i=>i.errorType).length,responseTimeSamples:samples.length,successRatePercent:65.96,avgResponseTimeMs:140,firstCheckAt:items.at(-1).checkedAt,lastCheckAt:items[0].checkedAt}
const website=(siteId=id)=>({id:siteId,name:siteId===id?'History fixture A':'History fixture B',url:`https://example.com/${siteId}`,paused:false,createdAt:items.at(-1).checkedAt,updatedAt:items[0].checkedAt,status:'DOWN',stale:false,lastCheck:items[0]})
const requests=[],errors=[]
let failNext=false
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),parts=url.pathname.split('/'),siteId=Number(parts[3])
  assert.equal(route.request().method(),'GET','History verification must not mutate any data')
  if(url.pathname.endsWith('/audit')||url.pathname.endsWith('/audit/browser'))return route.fulfill({json:{state:'NOT_STARTED'}})
  if(url.pathname.endsWith('/checks')){
    const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??100)
    requests.push({offset,limit,to:url.searchParams.get('to')})
    if(failNext&&offset===20){failNext=false;return route.fulfill({status:503,json:{}})}
    return route.fulfill({json:{websiteId:siteId,window:{from:url.searchParams.get('from'),to:url.searchParams.get('to'),bucketSeconds:3600},limit,offset,total:47,hasMore:offset+limit<47,summary,responseTimeSeries:[{from:items.at(-1).checkedAt,to:items[0].checkedAt,totalChecks:47,successfulChecks:31,redirectChecks:0,failedChecks:16,networkFailures:8,responseTimeSamples:samples.length,avgResponseTimeMs:140}],items:items.slice(offset,offset+limit)}})
  }
  if(siteId===990002)await new Promise(resolve=>setTimeout(resolve,600))
  return route.fulfill({json:website(siteId)})
})
const table=page.locator('.history-table')
const waitRows=(first,count)=>page.waitForFunction(({first,count})=>{const rows=[...document.querySelectorAll('.history-table tbody tr')];return rows.length===count&&Number(rows[0]?.dataset.checkId)===first},{first,count})
const ids=async()=>table.locator('tbody tr').evaluateAll(rows=>rows.map(row=>Number(row.dataset.checkId)))
try{
  const source=await readFile(new URL('../src/HistoryPanel.tsx',import.meta.url),'utf8')
  for(const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
  await page.goto(`${base}/websites/${id}`,{waitUntil:'networkidle'})
  await page.locator('.language-picker select').selectOption('en')
  await waitRows(1047,20)
  assert.equal((await ids()).length,20)
  assert.equal((await ids())[0],1047)
  const wholeSummary=await page.locator('.history-summary').innerText()
  const anchor=requests.at(-1).to
  failNext=true
  await page.getByRole('button',{name:'Next',exact:true}).click()
  await page.getByRole('alert').waitFor()
  await page.getByRole('button',{name:'Retry',exact:true}).click()
  await waitRows(1027,20)
  assert.equal((await ids())[0],1027)
  assert.equal(requests.at(-1).to,anchor,'Paging must keep the window fixed')
  assert.equal(await page.locator('.history-summary').innerText(),wholeSummary)
  await page.getByRole('button',{name:'Next',exact:true}).click()
  await waitRows(1007,7)
  assert.equal((await ids()).length,7)
  assert.equal((await ids()).at(-1),1001)
  assert.equal(await page.getByRole('button',{name:'Next',exact:true}).isDisabled(),true)
  await page.goBack();await waitRows(1027,20)
  assert.equal((await ids())[0],1027)
  await page.reload({waitUntil:'networkidle'});await waitRows(1027,20)
  assert.equal((await ids())[0],1027)
  await page.getByLabel('Time range',{exact:true}).selectOption('week');await waitRows(1047,20)
  assert.equal((await ids())[0],1047)
  assert.equal(new URL(page.url()).searchParams.has('page'),false)
  await page.goto(`${base}/websites/${id}?range=week&page=501`,{waitUntil:'networkidle'});await table.waitFor()
  await page.waitForURL('**page=3')
  await waitRows(1007,7)
  assert.equal((await ids()).length,7)
  for(const [language,next] of [['he','הבא'],['ar','التالية'],['en','Next'],['ru','Далее']]){
    await page.locator('.language-picker select').selectOption(language)
    await page.getByRole('button',{name:next,exact:true}).waitFor()
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:1000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
      if(width===390){const region=page.locator('.history-panel .table-scroll');await region.focus();await page.keyboard.press(language==='he'||language==='ar'?'ArrowLeft':'ArrowRight');await page.waitForFunction(()=>Math.abs(document.querySelector('.history-panel .table-scroll').scrollLeft)>0);await region.evaluate(node=>{node.scrollLeft=0})}
    }
  }
  await page.locator('.language-picker select').selectOption('en')
  await page.getByRole('button',{name:'First',exact:true}).click();await waitRows(1047,20)
  assert.ok((await table.innerText()).includes('Request timed out'))
  assert.ok((await table.innerText()).includes('HTTP error'))
  assert.ok((await table.innerText()).includes('Scheduled'))
  assert.ok((await table.innerText()).includes('5,000 ms'))
  assert.ok(await table.locator('tbody tr').first().locator('td').evaluateAll(cells=>cells.every(cell=>getComputedStyle(cell).display==='table-cell')))
  await page.screenshot({path:fileURLToPath(new URL('../../.tools/day10-history.png',import.meta.url)),fullPage:true})
  await page.evaluate(()=>{history.pushState({},'','/websites/990002');dispatchEvent(new PopStateEvent('popstate'))})
  await page.getByRole('heading',{name:'Website details',exact:true}).waitFor()
  assert.equal(await page.locator('.detail-banner a[href="https://example.com/990001"]').count(),0)
  await page.getByRole('heading',{name:'History fixture B',exact:true}).waitFor()
  assert.deepEqual(errors,[])
  const report={pages:[20,20,7],allRecordsReachable:true,summaryStableAcrossPages:true,fixedTimeWindow:true,retryKeepsPage:true,backAndReload:true,rangeResetsPage:true,outOfRangeClamped:true,fourLanguages:true,keyboardScrollFourDirections:true,responsive:true,errorReasonsAndAttemptDuration:true,alignedTableCells:true,previousTargetHidden:true,noDataMutations:true,runtimeErrors:0}
  await writeFile(new URL('../../.tools/day10-history-verification.json',import.meta.url),JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
}finally{await browser.close()}
