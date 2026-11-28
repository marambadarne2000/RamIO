import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
import {translations} from '../src/translations.ts'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173',id=990078,when='2026-11-22T10:00:00Z'
const browser=await chromium.launch(browserOptions()),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[]
page.on('pageerror',error=>errors.push(error.message))
let items=[],writes=[],scenarioVersion=1,revision=0,rejectRun=true
const scenario=()=>({id:31,name:'Show details',version:scenarioVersion,stale:false,startPath:'/',steps:[{action:'CLICK',selector:'#open',expectation:'VISIBLE',expectedSelector:'#panel',expected:null},{action:'ASSERT',selector:'',expectation:'TEXT',expectedSelector:'#panel',expected:'Ready'}]})
const summary=()=>Object.fromEntries(['PASS','FAIL','NOT_CHECKED','UNMAPPED','OUTDATED'].map(key=>[key,items.filter(item=>item.status===key).length]))
await page.route('**/api/**',route=>{
 const req=route.request(),path=new URL(req.url()).pathname
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path.endsWith('/scenarios'))return route.fulfill({json:[scenario()]})
 if(path.endsWith('/requirements')&&req.method()==='GET')return route.fulfill({json:{websiteUrl:'https://requirements.fixture.example/',targetRevision:revision,evaluatedAt:when,requirements:items,summary:summary()}})
 if(path.endsWith('/requirements')&&req.method()==='POST'){const value=req.postDataJSON();assert.equal(value.targetRevision,revision);items=[{...value,id:71,version:1,status:value.scenarioId?'NOT_CHECKED':'UNMAPPED',reason:'NO_MATCHING_RUN',evidence:null}];writes.push('CREATE');return route.fulfill({status:201,json:items[0]})}
 if(path.endsWith('/requirements/71')&&req.method()==='PATCH'){const value=req.postDataJSON();if(value.version!==items[0].version||value.targetRevision!==revision)return route.fulfill({status:409,json:{code:'REQUIREMENT_CHANGED'}});items=[{...value,id:71,version:value.version+1,status:'NOT_CHECKED',reason:'NO_MATCHING_RUN',evidence:null}];writes.push('EDIT');return route.fulfill({json:items[0]})}
 if(path.endsWith('/requirements/71')&&req.method()==='DELETE'){assert.equal(Number(new URL(req.url()).searchParams.get('version')),items[0].version);items=[];writes.push('DELETE');return route.fulfill({status:204})}
 if(path.endsWith('/scenarios/31/run')){if(rejectRun){rejectRun=false;return route.fulfill({status:503,json:{}})}return route.fulfill({status:202,json:{id:502}})}
 throw Error(`Unexpected API ${req.method()} ${path}`)
})
const tr=(key,lang='he')=>lang==='he'?key:translations[key][{en:0,ar:1,ru:2}[lang]]
try{
 for(const file of ['RequirementsPage.tsx','RequirementEvidence.tsx','requirement-report.ts'])for(const match of (await readFile(new URL('../src/'+file,import.meta.url),'utf8')).matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g))assert.ok(translations[match[2]],`Missing translation: ${match[2]}`)
 await page.goto(`${base}/websites/${id}/requirements`,{waitUntil:'networkidle'})
 for(const lang of ['he','ar','en','ru']){await page.locator('.language-picker select').selectOption(lang);await page.getByRole('heading',{name:tr('דרישות לקוח',lang),exact:true}).waitFor();for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${lang}/${width}`)}}
 await page.locator('.language-picker select').selectOption('he')
 await page.getByLabel('כותרת הדרישה',{exact:true}).fill('Details panel')
 await page.getByLabel('דרישת הלקוח וקריטריוני הקבלה',{exact:true}).fill('<script>literal requirement</script> Click opens visible Ready details.')
 await page.getByLabel('נתיב העמוד או המשימה',{exact:true}).fill('/details')
 await page.getByRole('button',{name:'שמירת דרישה',exact:true}).click();await page.locator('.requirement-card').waitFor();assert.equal(items[0].status,'UNMAPPED');assert.ok(await page.locator('.requirement-card').getByRole('button',{name:'בדיקת הדרישה',exact:true}).isDisabled())
 await page.locator('.requirement-card').getByRole('button',{name:'עריכה',exact:true}).click();await page.getByLabel('תרחיש מקושר',{exact:true}).selectOption('31');assert.ok(await page.getByRole('button',{name:'שמירת דרישה',exact:true}).isDisabled());await page.locator('.requirement-criteria input[type=checkbox]').nth(0).check();await page.locator('.requirement-criteria input[type=checkbox]').nth(1).check();await page.getByRole('button',{name:'שמירת דרישה',exact:true}).click();await page.locator('.success-notice').waitFor();assert.equal(items[0].version,2);assert.deepEqual(items[0].stepNumbers,[1,2])
 items[0].status='PASS';items[0].evidence={auditId:502,state:'COMPLETED',startedAt:when,scenarioVersion:1,criteria:[{step:1,verdict:'PASS'},{step:2,verdict:'PASS'}]};await page.getByRole('button',{name:'רענון נתונים',exact:true}).click();await page.locator('.requirement-card').getByText('הקריטריונים עברו',{exact:false}).waitFor()
 await page.getByLabel('סינון דרישות',{exact:true}).selectOption('FAIL');assert.equal(await page.locator('.requirement-card').count(),0);await page.getByLabel('סינון דרישות',{exact:true}).selectOption('ALL')
 const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'הורדת דוח דרישות',exact:true}).click();const download=await downloading,destination=fileURLToPath(new URL('../../.tools/requirements-export.html',import.meta.url));await download.saveAs(destination);const html=await readFile(destination,'utf8');assert.ok(html.includes('&lt;script&gt;literal requirement&lt;/script&gt;'));assert.ok(html.includes('scan=502'));assert.ok(!html.includes('<script>literal'))
 await page.screenshot({path:fileURLToPath(new URL('../../.tools/requirements-page.png',import.meta.url)),fullPage:true})
 scenarioVersion=2;items[0].status='OUTDATED';await page.reload({waitUntil:'networkidle'});assert.ok(await page.locator('.requirement-card').getByRole('button',{name:'בדיקת הדרישה',exact:true}).isDisabled());await page.locator('.requirement-card').getByRole('button',{name:'עריכה',exact:true}).click();assert.equal(await page.locator('.requirement-criteria input:checked').count(),0)
 await page.locator('.requirement-criteria input[type=checkbox]').nth(0).check();await page.getByRole('button',{name:'שמירת דרישה',exact:true}).click();await page.locator('.success-notice').waitFor();assert.equal(items[0].scenarioVersion,2)
 await page.locator('.requirement-card').getByRole('button',{name:'עריכה',exact:true}).click();items[0].version++;await page.getByRole('button',{name:'שמירת דרישה',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(items[0].version,4)
 await page.locator('.requirement-card').getByRole('button',{name:'בדיקת הדרישה',exact:true}).click();await page.getByRole('alert').waitFor();assert.ok(page.url().endsWith('/requirements'))
 await page.locator('.requirement-card').getByRole('button',{name:'מחיקה',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'ביטול',exact:true}).click();assert.ok(!writes.includes('DELETE'))
 await page.locator('.requirement-card').getByRole('button',{name:'מחיקה',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'אישור מחיקה',exact:true}).click();await page.getByText('אין דרישות להצגה. הוסיפי דרישה או שנו את הסינון.',{exact:true}).waitFor();assert.ok(writes.includes('DELETE'));assert.deepEqual(errors,[])
 await writeFile(new URL('../../.tools/requirements-ui-result.json',import.meta.url),JSON.stringify({status:'PASS',languages:4,widths:[320,390,1440],crud:true,mappingAndStaleReview:true,conflicts:true,escapedExport:true,evidenceLink:true,confirmedDelete:true,userDataWrites:0}))
 console.log('PASS: client requirements in four languages, responsive layout, explicit acceptance mapping, stale review, version conflict, busy recovery, escaped export and deletion')
}finally{await browser.close()}
