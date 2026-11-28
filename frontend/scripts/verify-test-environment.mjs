import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {browserOptions} from './browser-options.mjs'
const base=process.env.RAMIO_PREVIEW_URL??'http://127.0.0.1:5173',site=990080,secret='runtime-only-ui-password',browser=await chromium.launch(browserOptions()),page=await browser.newPage({viewport:{width:1200,height:900}})
let scenario=null,attempts=0,runPayload=null
await page.route('**/api/**',route=>{const req=route.request(),path=new URL(req.url()).pathname
 if(path==='/api/monitoring')return route.fulfill({json:{enabled:true}})
 if(path==='/api/audits/active')return route.fulfill({json:{running:false}})
 if(path.endsWith('/scenarios/context'))return route.fulfill({json:{websiteUrl:'https://auth.fixture.example/',targetRevision:0}})
 if(path===`/api/websites/${site}`)return route.fulfill({json:{id:site,name:'Auth fixture',url:'https://auth.fixture.example/'}})
 if(path.endsWith('/scenarios')&&req.method()==='GET')return route.fulfill({json:scenario?[scenario]:[]})
 if(path.endsWith('/scenarios')&&req.method()==='POST'){scenario={...req.postDataJSON(),id:41,version:1,stale:false};assert.ok(!JSON.stringify(scenario).includes(secret));return route.fulfill({status:201,json:scenario})}
 if(path.endsWith('/scenarios/41/run')){runPayload=req.postDataJSON();attempts++;return route.fulfill({status:503,json:{code:'BUSY'}})}
 throw Error(`Unexpected ${path}`)
})
try{
 await page.goto(`${base}/websites/${site}/scenarios`,{waitUntil:'networkidle'});await page.locator('.language-picker select').selectOption('he');await page.getByLabel('שם התרחיש',{exact:true}).fill('Login fixture');await page.getByLabel('פרופיל בדיקה',{exact:true}).selectOption('TEST_ENVIRONMENT');await page.getByLabel('כתובות כתיבה מותרות — שורה לכל פעולה',{exact:true}).fill('POST /login\nPOST /api/items');await page.locator('.scenario-step').getByLabel('פעולה',{exact:true}).selectOption('FILL');await page.getByLabel('בורר הרכיב לפעולה',{exact:true}).fill('#password');await page.getByLabel('ערך בדיקה להקלדה',{exact:true}).fill('{{password}}');await page.getByLabel('בורר הרכיב לבדיקה',{exact:true}).fill('#login');await page.getByRole('button',{name:'שמירת תרחיש',exact:true}).click();await page.locator('.scenario-card').waitFor();assert.equal(scenario.profile.writes.length,2)
 await page.locator('.scenario-card').getByRole('button',{name:'הרצת תרחיש',exact:true}).click();const dialog=page.getByRole('dialog',{name:'הרצה בסביבת בדיקה',exact:true});await dialog.waitFor();assert.ok(await dialog.getByRole('button',{name:'אישור והרצת בדיקה',exact:true}).isDisabled());await dialog.getByLabel('password',{exact:true}).fill(secret);await dialog.getByLabel('יש לי הרשאה לבצע את הפעולות המוגדרות באתר הבדיקה הזה.',{exact:true}).check();await dialog.getByRole('button',{name:'אישור והרצת בדיקה',exact:true}).click();await dialog.getByRole('alert').waitFor();assert.equal(runPayload.secrets.password,secret);assert.equal(runPayload.authorized,true);assert.equal(await dialog.getByLabel('password',{exact:true}).inputValue(),'');assert.ok(!await page.evaluate(value=>JSON.stringify(localStorage).includes(value),secret));assert.ok(!JSON.stringify(scenario).includes(secret));await dialog.getByRole('button',{name:'ביטול',exact:true}).click();assert.equal(attempts,1)
 console.log('PASS: test profile editor, exact write rules, per-run authorization, ephemeral credential entry, cleared credentials after rejected run and no saved secret values')
}finally{await browser.close()}
