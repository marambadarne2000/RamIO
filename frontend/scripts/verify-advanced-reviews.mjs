import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
import {analyzeSource} from './analyze-source.mjs'
import {translations} from '../src/translations.ts'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173',site=990079,when='2026-11-23T10:00:00Z',source='debugger;\nif(typeof value === "undefinded") console.log(value);'
// The isolated Docker frontend has an internal HTTP hostname. Match the secure
// localhost/HTTPS context used by the actual application, only for this test origin.
const options=browserOptions(),browser=await chromium.launch({...options,args:[...(options.args??[]),`--unsafely-treat-insecure-origin-as-secure=${new URL(base).origin}`]}),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[];page.on('pageerror',error=>errors.push(error.message))
let configured=false,records=[],imports={},importedDraft=null,configKey='',reject=false
await page.route('**/api/**',route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path==='/api/ai/status')return route.fulfill({json:{configured,...(configured?{provider:'OPENAI',model:'fixture-model'}:{})}})
 if(path==='/api/ai/session'&&req.method()==='POST'){configKey=req.postDataJSON().apiKey;configured=true;return route.fulfill({json:{configured:true,provider:'OPENAI',model:'fixture-model'}})}
 if(path==='/api/ai/session'&&req.method()==='DELETE'){configured=false;return route.fulfill({status:204})}
 if(path.endsWith('/scenarios/context'))return route.fulfill({json:{websiteUrl:'https://review.fixture.example/',targetRevision:0}})
 if(path.endsWith('/reviews')&&req.method()==='GET')return route.fulfill({json:records.map(item=>({id:item.id,kind:item.kind,createdAt:when})).reverse()})
 if(path.endsWith('/reviews/code')){const input=req.postDataJSON();const result={id:1,kind:'CODE',targetRevision:0,report:analyzeSource(input)};records.push(result);return route.fulfill({json:result})}
 if(path.endsWith('/reviews/requirements')){if(reject)return route.fulfill({status:503,json:{code:'AI_UNAVAILABLE'}});assert.ok(req.postDataJSON().consent);const result={id:2,kind:'REQUIREMENTS',targetRevision:0,report:{engine:'AI_REQUIREMENT_DRAFT_V1',createdAt:when,summary:'Drafts require real execution.',criteria:[{title:'<script>literal criterion</script>',description:'Show visible panel',pagePath:'/',assessment:'INSUFFICIENT_EVIDENCE',steps:[{action:'CLICK',selector:'#show',expectation:'VISIBLE',expectedSelector:'#panel',timeoutMs:3000}]}],advisory:true}};records.push(result);return route.fulfill({json:result})}
 if(path.endsWith('/reviews/2/criteria/0/import')){importedDraft=req.postDataJSON().draft;imports[0]={scenarioId:51,requirementId:61};return route.fulfill({json:imports[0]})}
 const report=path.match(/\/reviews\/(\d+)$/);if(report){const value=records.find(item=>item.id===Number(report[1]));return value?route.fulfill({json:{...value,imports}}):route.fulfill({status:404,json:{}})}
 throw Error(`Unexpected API ${req.method()} ${path}`)
})
const tr=(key,lang='he')=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const file of ['AdvancedReviewsPage.tsx','TestEnvironment.tsx'])for(const match of (await readFile(new URL('../src/'+file,import.meta.url),'utf8')).matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
 await page.goto(`${base}/websites/${site}/reviews`,{waitUntil:'networkidle'})
 for(const lang of ['he','ar','en','ru']){await page.locator('.language-picker select').selectOption(lang);await page.getByRole('heading',{name:tr('ניתוח קוד ודרישות',lang),exact:true}).waitFor();for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}`)}}
 await page.locator('.language-picker select').selectOption('he');await page.getByLabel('קוד מקור',{exact:true}).fill(source);await page.getByRole('button',{name:'התחלת ניתוח',exact:true}).click();await page.waitForURL('**?review=1');await page.getByRole('heading',{name:'תוצאות הניתוח #1'}).waitFor()
 assert.ok((await page.locator('.review-results').innerText()).includes('INVALID_TYPEOF'))
 await page.getByLabel('סקרתי את התיקונים המוצעים. הורדה יוצרת עותק חדש ואינה משנה את המקור או מוכיחה שהתיקון נבדק בהרצה.',{exact:true}).check();const downloading=page.waitForEvent('download');await page.getByRole('button',{name:/הורדת קוד עם תיקונים מוצעים/}).click();const download=await downloading,destination=fileURLToPath(new URL('../../.tools/proposed-home.tsx',import.meta.url));await download.saveAs(destination);const patched=await readFile(destination,'utf8');assert.ok(patched.includes('"undefined"')&&!patched.includes('debugger;'));assert.ok(!analyzeSource({files:[{name:'Home.tsx',content:patched}]}).findings.some(item=>['INVALID_TYPEOF','DEBUGGER'].includes(item.rule)))
 await page.getByRole('button',{name:'הבנת דרישות והשוואה',exact:true}).click();await page.getByLabel('דרישות הלקוח בשפה חופשית',{exact:true}).fill('Clicking Show must open the details panel.');assert.ok(await page.getByRole('button',{name:'התחלת ניתוח',exact:true}).isDisabled());await page.locator('.review-settings summary').click();await page.getByLabel('מזהה מודל',{exact:true}).fill('fixture-model');await page.getByLabel('מפתח API',{exact:true}).fill('fixture-ui-private-key');await page.getByRole('button',{name:'שמירת הגדרת מודל',exact:true}).click();await page.locator('.success-notice').waitFor();assert.equal(configKey,'fixture-ui-private-key');assert.equal(await page.getByLabel('מפתח API',{exact:true}).inputValue(),'')
 await page.getByLabel('אני מאשרת להעביר את הקוד או הדרישות והראיות למודל שנבחר לצורך הניתוח.',{exact:true}).check();await page.getByRole('button',{name:'התחלת ניתוח',exact:true}).click();await page.waitForURL('**?review=2');await page.getByRole('heading',{name:'<script>literal criterion</script>',exact:true}).waitFor();assert.equal(await page.locator('script').evaluateAll(nodes=>nodes.some(node=>node.textContent.includes('literal criterion'))),false)
 const json=page.getByLabel('סקירה ועריכת טיוטת התרחיש',{exact:true}),draft=JSON.parse(await json.inputValue());draft.steps[0].selector='#reviewed';await json.fill(JSON.stringify(draft,null,2));await page.getByLabel('סקרתי את הקריטריונים, הבוררים והתוצאות הצפויות לפני שמירת הטיוטה.',{exact:true}).check();await page.getByRole('button',{name:'שמירת טיוטה כתרחיש וכדרישה',exact:true}).click();await page.getByRole('link',{name:'פתיחת תרחישים',exact:true}).waitFor();assert.equal(importedDraft.steps[0].selector,'#reviewed')
 const exporting=page.waitForEvent('download');await page.getByRole('button',{name:'הורדת דוח',exact:true}).click();const exported=await exporting,htmlPath=fileURLToPath(new URL('../../.tools/advanced-review-export.html',import.meta.url));await exported.saveAs(htmlPath);const html=await readFile(htmlPath,'utf8');assert.ok(html.includes('&lt;script&gt;literal criterion&lt;/script&gt;'));assert.ok(!html.includes('fixture-ui-private-key'))
 await page.screenshot({path:fileURLToPath(new URL('../../.tools/advanced-reviews.png',import.meta.url)),fullPage:true})
 reject=true;await page.getByRole('button',{name:'התחלת ניתוח',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(records.length,2);assert.deepEqual(errors,[])
 console.log('PASS: advanced reviews in four languages, source diagnostics, hash-checked proposed patch download, ephemeral AI settings, consent, editable drafts, safe export, import and provider failure handling')
}finally{await browser.close()}
