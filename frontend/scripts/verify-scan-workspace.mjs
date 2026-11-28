import { browserOptions } from './browser-options.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
const browser=await chromium.launch({...browserOptions()})
const page=await browser.newPage({viewport:{width:1440,height:1000}})
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173'
try {
  const sites=await(await page.request.get(`${base}/api/websites`)).json()
  assert.ok(sites.length)
  const id=sites[0].id
  let busy=true,running=false,polls=0
  await page.route('**/api/audits/active',route=>route.fulfill({json:{running:busy,name:'Other website',websiteId:9999,mode:'BROWSER'}}))
  await page.route(`**/api/websites/${id}/audit`,async route=>{
    if(route.request().method()==='POST'){running=true;return route.fulfill({status:202,json:{id:99001,state:'RUNNING'}})}
    if(running){polls++;await new Promise(resolve=>setTimeout(resolve,300))}
    return route.fulfill({json:running?{id:99001,state:'RUNNING',startedAt:new Date(Date.now()-3000).toISOString()}:{state:'NOT_STARTED'}})
  })
  await page.route(`**/api/websites/${id}/audit/browser`,route=>route.fulfill({status:route.request().method()==='POST'?503:200,json:{state:'NOT_STARTED'}}))
  await page.goto(`${base}/websites/${id}`,{waitUntil:'networkidle'})
  await page.locator('.language-picker select').selectOption('en')
  const cards=page.locator('.audit-workspace .audit-controls')
  assert.equal(await cards.count(),2)
  const start=cards.first().getByRole('button',{name:'Detailed scan',exact:true})
  assert.ok(await start.isDisabled())
  await page.getByText('A scan is running for Other website. You can start after it finishes.').first().waitFor()
  busy=false
  await page.waitForFunction(()=>!document.querySelector('.audit-workspace button').disabled)
  await start.click()
  await cards.first().locator('.scan-progress').waitFor()
  await page.waitForTimeout(5800)
  assert.ok(polls>=2,'Must actually poll a live job')
  assert.equal(await cards.first().locator('.scan-progress').count(),1,'Progress must remain visible during polling')
  assert.ok(await cards.first().getByRole('button').first().isDisabled())
  await cards.nth(1).getByRole('button',{name:'Browser functional test',exact:true}).click()
  await cards.nth(1).getByRole('alert').waitFor()
  assert.ok((await cards.nth(1).getByRole('alert').innerText()).includes('Another scan is running.'))
  for(const language of ['he','ar','en','ru']) {
    await page.locator('.language-picker select').selectOption(language)
    for(const width of [320,390,1440]) {
      await page.setViewportSize({width,height:1000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${language}/${width}: overflow`)
    }
  }
  await page.screenshot({path:fileURLToPath(new URL('../../.tools/scan-workspace.png',import.meta.url)),fullPage:true})
  await page.goto(`${base}/websites`,{waitUntil:'networkidle'})
  assert.equal(await page.locator('.site-table .audit-controls').count(),0,'Reports must not clutter table actions')
  assert.equal(await page.locator('.site-table .scan-link').count(),sites.length)
  await page.screenshot({path:fileURLToPath(new URL('../../.tools/scan-list.png',import.meta.url)),fullPage:true})
  console.log('PASS: compact list; two scan cards; global busy state; stable progress across polling; precise 503; four languages; mobile; zero user-data writes')
} finally {await browser.close()}
