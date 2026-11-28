import { browserOptions } from './browser-options.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { translations } from '../src/translations.ts'
const browser=await chromium.launch({...browserOptions()})
const page=await browser.newPage({viewport:{width:1440,height:1000}})
const errors=[];page.on('pageerror',e=>errors.push(e.message))
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173'
const findings=[
  {outcome:'FAIL',rule:'HTTP',page:'https://example.com/missing',location:'img',detail:'HTTP 404'},
  {outcome:'SKIP',rule:'BROWSER_ACTION',page:'https://example.com/',location:'Delete record',detail:'STATE_CHANGING_ACTION'},
  {outcome:'WARN',rule:'RESOURCE_REDIRECT',page:'https://example.com/cdn-cgi/challenge-platform/main.js',location:'script',detail:'Redirected code was loaded; relative imports may still require review'},
  {outcome:'WARN',rule:'BROWSER_LAYOUT',page:'https://example.com/',location:'390px',detail:'Horizontal overflow'},
  {outcome:'FAIL',rule:'IMAGE_ALT',page:'https://example.com/',location:'img#logo',detail:'<script>window.solutionInjection=true</script>'},
]
let fail=false,stateOverride=null
await page.route('**/api/**',route=>{
  assert.equal(route.request().method(),'GET','Solutions must never write website data')
  const path=new URL(route.request().url()).pathname
  if(path.endsWith('/audit/browser'))return route.fulfill(fail?{status:503,json:{}}:stateOverride?{json:{state:stateOverride}}:{json:{state:'COMPLETED',report:{finishedAt:new Date().toISOString(),limited:true,findings}}})
  if(path.endsWith('/audit'))return route.fulfill({json:{state:'NOT_STARTED'}})
  if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
  return route.fulfill({json:{id:990001,name:'Solutions fixture',url:'https://example.com/'}})
})
const translated=(key,lang)=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try {
  for(const file of ['SolutionsPage.tsx','remediation.ts']) {
    const source=await readFile(new URL(`../src/${file}`,import.meta.url),'utf8')
    for(const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
  }
  await page.goto(`${base}/websites/990001/solutions`,{waitUntil:'networkidle'})
  for(const lang of ['he','ar','en','ru']) {
    await page.locator('.language-picker select').selectOption(lang)
    await page.getByRole('heading',{name:translated('פתרונות לממצאים',lang),exact:true}).waitFor()
    assert.equal(await page.locator('.solution-card').count(),5)
    await page.getByRole('heading',{name:translated('מידע על הסורק',lang),exact:true}).waitFor()
    assert.ok(!(await page.locator('.solutions-grid').innerText()).includes(translated('הגנת האתר הגבילה את הבדיקה האוטומטית. זו אינה הוכחה לתקלה באתר.',lang)))
    assert.ok((await page.locator('.solution-card').first().innerText()).includes('404'))
    assert.equal(await page.evaluate(()=>window.solutionInjection),undefined)
    assert.ok((await page.title()).includes(translated('פתרונות לממצאים',lang)))
    for(const width of [320,390,1440]) {
      await page.setViewportSize({width,height:1000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}: overflow ${JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll("main *")].filter(n=>n.getBoundingClientRect().right>innerWidth+1).map(n=>({tag:n.tagName,cls:n.className,width:n.getBoundingClientRect().width})).slice(0,10)))}`)
    }
    if(lang==='he')await page.screenshot({path:fileURLToPath(new URL('../../.tools/day12-solutions.png',import.meta.url)),fullPage:true})
  }
  await page.locator('.solution-toolbar select').nth(1).selectOption('HTTP')
  await page.waitForFunction(()=>document.querySelectorAll('.solution-card').length===1)
  assert.equal(await page.locator('.solution-card').count(),1)
  await page.reload({waitUntil:'networkidle'})
  assert.equal(await page.locator('.solution-card').count(),1,'Filter must survive reload')
  await page.locator('.solution-toolbar select').first().selectOption('static')
  await page.getByRole('heading',{name:translated('אין עדיין דוח לפתרון ממצאים','ru')}).waitFor()
  fail=true
  await page.locator('.solution-toolbar select').first().selectOption('browser')
  await page.getByRole('alert').waitFor()
  fail=false
  await page.getByRole('button',{name:'Повторить',exact:true}).click()
  await page.locator('.solution-card').first().waitFor()
  await page.keyboard.press('Tab')
  assert.ok(await page.evaluate(()=>document.activeElement!==document.body))
  findings.push(...Array.from({length:25},(_,i)=>({...findings[1],location:`Extra control ${i}`})))
  await page.reload({waitUntil:'networkidle'})
  assert.equal(await page.locator('.solution-card').count(),20)
  await page.getByRole('button',{name:translated('הבא','ru'),exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('.solution-card').length===10)
  assert.ok(page.url().includes('page=2'))
  await page.reload({waitUntil:'networkidle'})
  assert.equal(await page.locator('.solution-card').count(),10)
  await page.goto(`${base}/websites/990001/solutions?page=9999`,{waitUntil:'networkidle'})
  await page.waitForFunction(()=>new URL(location.href).searchParams.get('page')==='2')
  assert.equal(await page.locator('.solution-card').count(),10)
  await page.goto(`${base}/websites/990001/solutions?rule=OLD_RULE`,{waitUntil:'networkidle'})
  await page.waitForFunction(()=>!new URL(location.href).searchParams.has('rule'))
  assert.equal(await page.locator('.solution-card').count(),20)
  stateOverride='FAILED'
  await page.reload({waitUntil:'networkidle'})
  await page.getByRole('alert').waitFor()
  stateOverride='RUNNING'
  await page.reload({waitUntil:'networkidle'})
  await page.getByText(translated('סריקה מתבצעת…','ru'),{exact:true}).waitFor()
  assert.deepEqual(errors,[])
  await writeFile(new URL('../../.tools/day12-solutions-verification.json',import.meta.url),JSON.stringify({status:'PASS',languages:4,widths:[320,390,1440],filterPersists:true,emptyState:true,retry:true,untrustedContentEscaped:true,userDataWrites:0}))
  console.log('PASS: solutions, four languages, responsive layout, persisted filters, empty/error/retry, escaping and zero writes')
}finally{await browser.close()}
