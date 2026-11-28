import { browserOptions } from './browser-options.mjs'
import { stableSites } from './verification-helpers.mjs'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { translations } from '../src/translations.ts'

const base = process.env.RAMIO_PREVIEW_URL ?? 'http://127.0.0.1:5173'
const artifacts = fileURLToPath(new URL('../../.tools/', import.meta.url))
await mkdir(artifacts, { recursive: true })
const browser = await chromium.launch({ ...browserOptions() })
const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, locale: 'he-IL' })
const page = await context.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))
const api = async (path, method = 'GET', data) => {
  const response = await page.request.fetch(`${base}/api${path}`, { method, data })
  assert.ok(response.ok(), `${method} ${path}: ${response.status()}`)
  return response.status() === 204 ? null : response.json()
}
const before = await api('/websites')
let createdId
const name = `RamIO QA ${Date.now()}`
const url = `https://example.com/ramio-ui-${Date.now()}`
const dialog = page.locator('.management-dialog')
const save = () => dialog.locator('button[type="submit"]')
const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Document overflow')
const selectLanguage = async code => { await page.locator('.language-picker select').selectOption(code); await page.waitForFunction(code => document.documentElement.lang === code, code) }
try {
  assert.ok(before.length < 10, 'Verification requires one free website slot')
  assert.equal(Object.values(translations).filter(row => row.length !== 3 || row.some(text => !text)).length, 0)
  for (const file of ['App.tsx', 'components.tsx', 'management.tsx', 'ManualCheckButton.tsx', 'format.ts', 'api.ts']) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')
    for (const match of source.matchAll(/(['"])([^'"\n]*[\u0590-\u05ff][^'"\n]*)\1/g)) assert.ok(translations[match[2]], `Missing translations: ${match[2]}`)
  }
  await page.goto(`${base}/websites`, { waitUntil: 'networkidle' })
  for (const [code, direction, heading, add] of [['he', 'rtl', 'האתרים שלי', 'הוספת אתר'], ['ar', 'rtl', 'مواقعي', 'إضافة موقع'], ['en', 'ltr', 'My websites', 'Add website'], ['ru', 'ltr', 'Мои сайты', 'Добавить сайт']]) {
    await selectLanguage(code)
    assert.equal(await page.locator('html').getAttribute('dir'), direction)
    await page.getByRole('heading', { name: heading, exact: true }).waitFor()
    await page.getByRole('button', { name: add, exact: true }).click()
    assert.ok(await dialog.isVisible())
    if (code !== 'he') assert.doesNotMatch(await dialog.innerText(), /[\u0590-\u05ff]/)
    await page.keyboard.press('Escape')
    await noOverflow()
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 })
      await noOverflow()
    }
    await page.screenshot({ path: resolve(artifacts, `day08-${code}-desktop.png`), fullPage: true })
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await page.locator('.language-picker select').inputValue(), code)
    assert.equal(await page.locator('html').getAttribute('dir'), direction)
  }
  await selectLanguage('en')
  await page.getByRole('button', { name: 'Add website', exact: true }).click()
  await save().click()
  await dialog.getByRole('alert').waitFor()
  assert.match(await dialog.getByRole('alert').innerText(), /1–120/)
  await dialog.locator('[name=name]').fill(name)
  await dialog.locator('[name=url]').fill('javascript:alert(1)')
  await save().click()
  assert.match(await dialog.getByRole('alert').innerText(), /HTTP/)
  await dialog.locator('[name=url]').fill('https://example.com:444/')
  await save().click()
  await dialog.getByRole('alert').filter({ hasText: 'standard port' }).waitFor()
  await dialog.locator('[name=url]').fill(url)
  let creations = 0
  await page.route('**/api/websites', async route => {
    if (route.request().method() === 'POST') { creations++; await new Promise(resolve => setTimeout(resolve, 500)) }
    await route.continue()
  })
  await save().click()
  await page.waitForFunction(() => document.querySelector('.management-dialog form')?.getAttribute('aria-busy') === 'true')
  assert.equal(await save().isDisabled(), true)
  await page.keyboard.press('Escape')
  assert.equal(await dialog.isVisible(), true, 'Pending requests must not be dismissed')
  await dialog.waitFor({ state: 'hidden' })
  await page.unroute('**/api/websites')
  assert.equal(creations, 1)
  createdId = (await api('/websites')).find(site => site.name === name)?.id
  assert.ok(createdId)
  await page.getByRole('searchbox').fill(name)
  let row = page.locator('tbody tr').filter({ hasText: name })
  assert.equal(await row.count(), 1)
  const action = async kind => { await row.getByRole('button', { name: kind }).click(); await dialog.waitFor() }
  await action(`Edit ${name}`)
  await dialog.locator('[name=name]').fill(`${name} edited`)
  await save().click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await api(`/websites/${createdId}`)).name, `${name} edited`)
  row = page.locator('tbody tr').filter({ hasText: name })
  await action(`Change monitoring for ${name} edited`)
  await save().click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await api(`/websites/${createdId}`)).paused, true)
  await page.getByRole('button', { name: 'Paused', exact: true }).click()
  assert.equal(await row.count(), 1)
  await action(`Change monitoring for ${name} edited`)
  await save().click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await api(`/websites/${createdId}`)).paused, false)
  await page.getByRole('button', { name: 'All websites', exact: true }).click()
  // Only the disposable website is measured. An HTTP or network result is valid.
  await api(`/websites/${createdId}/checks`, 'POST')
  assert.ok((await api(`/websites/${createdId}/checks`)).total > 0)
  await action(`Edit ${name} edited`)
  await dialog.locator('[name=name]').fill(`${name} edited`)
  await dialog.locator('[name=url]').fill(url.replace('https://example.com', 'HTTPS://EXAMPLE.COM:443'))
  assert.equal(await dialog.getByRole('checkbox').count(), 0, 'Equivalent URL must not request a history reset')
  await save().click()
  await dialog.waitFor({ state: 'hidden' })
  assert.ok((await api(`/websites/${createdId}/checks`)).total > 0, 'Renaming and equivalent URL must preserve history')
  await action(`Edit ${name} edited`)
  if (before.length) {
    await dialog.locator('[name=url]').fill(before[0].url)
    await dialog.getByRole('checkbox').check()
    await save().click()
    await dialog.getByRole('alert').filter({ hasText: 'already exists' }).waitFor()
  }
  await dialog.locator('[name=url]').fill(`${url}-changed`)
  assert.equal(await save().isDisabled(), true)
  await dialog.getByRole('checkbox').check()
  await save().click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await api(`/websites/${createdId}/checks`)).total, 0)
  await action(`Delete ${name} edited`)
  assert.equal(await dialog.getByRole('button', { name: 'Delete permanently', exact: true }).isDisabled(), true)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.ok(await api(`/websites/${createdId}`))
  await action(`Delete ${name} edited`)
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  createdId = undefined
  // Failed mutations retain the draft, present translated feedback and permit recovery.
  await page.getByRole('button', { name: 'Add website', exact: true }).click()
  await dialog.locator('[name=name]').fill(name)
  await dialog.locator('[name=url]').fill(url)
  await page.route('**/api/websites', route => route.request().method() === 'POST' ? route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' }) : route.continue())
  await save().click()
  await dialog.getByRole('alert').waitFor()
  assert.doesNotMatch(await dialog.getByRole('alert').innerText(), /[\u0590-\u05ff]/)
  assert.equal(await dialog.locator('[name=name]').inputValue(), name)
  assert.equal(await save().isEnabled(), true)
  await page.unroute('**/api/websites')
  await page.keyboard.press('Escape')
  // Exercise the capacity response without filling or changing the user's database.
  await page.getByRole('button', { name: 'Add website', exact: true }).click()
  await dialog.locator('[name=name]').fill(name)
  await dialog.locator('[name=url]').fill(url)
  await page.route('**/api/websites', route => route.request().method() === 'POST' ? route.fulfill({ status: 409, contentType: 'application/problem+json', body: '{"code":"WEBSITE_LIMIT"}' }) : route.continue())
  await save().click()
  await dialog.getByRole('alert').filter({ hasText: 'up to 10' }).waitFor()
  await page.unroute('**/api/websites')
  await page.keyboard.press('Escape')
  await page.getByRole('searchbox').fill('')
  const after = await api('/websites')
  assert.deepEqual(stableSites(after), stableSites(before), 'Existing website records must be preserved')
  // Overview, help, details and error states also translate, not just navigation.
  for (const code of ['ar', 'en', 'ru']) {
    await selectLanguage(code)
    await page.goto(base, { waitUntil: 'networkidle' })
    await page.locator('.metric-card').first().waitFor()
    const staticText = await page.locator('body').innerText()
    // Language options and user-supplied website names are intentionally not translated.
    let cleaned = staticText.replaceAll('עברית', '')
    for(const site of before)cleaned=cleaned.replaceAll(site.name,'')
    assert.doesNotMatch(cleaned, /[\u0590-\u05ff]/)
    await page.locator('.sidebar .help-link').click()
    assert.doesNotMatch(await page.locator('.help-dialog').innerText(), /[\u0590-\u05ff]/)
    await page.keyboard.press('Escape')
    if (before.length) {
      await page.goto(`${base}/websites/${before[0].id}?range=week`, { waitUntil: 'networkidle' })
      await page.locator('.history-panel').waitFor()
      assert.doesNotMatch((await page.locator('.history-panel').innerText()).replaceAll(before[0].name,''), /[\u0590-\u05ff]/)
    }
  }
  await selectLanguage('he')
  await page.goto(`${base}/websites`, { waitUntil: 'networkidle' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: resolve(artifacts, 'day08-mobile.png'), fullPage: true })
  assert.deepEqual(errors, [])
  const report = { languages: ['he', 'ar', 'en', 'ru'], translationCoverage: true, persistence: true, directions: true, responsiveWidths: [320, 390, 768, 1024, 1440], realCrud: true, pauseResume: true, historyResetConfirmation: true, renamePreservesHistory: true, deleteConfirmationAndCancel: true, singleSubmissionWhileBusy: true, duplicateUrl: before.length > 0, invalidInput: true, invalidTarget: true, capacityConflict: true, mutationFailureRetainsDraft: true, existingRecordsPreserved: true, runtimeErrors: errors.length }
  await writeFile(resolve(artifacts, 'day08-verification.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
} finally {
  if (createdId) await api(`/websites/${createdId}`, 'DELETE')
  // If creation succeeded before an assertion failed, remove only our uniquely named target.
  for (const site of await api('/websites')) if ((site.name === name || site.name === `${name} edited`) && site.url.startsWith(url)) await api(`/websites/${site.id}`, 'DELETE')
  await context.close()
  await browser.close()
}
