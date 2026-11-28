import { browserOptions } from './browser-options.mjs'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { translations } from '../src/translations.ts'

const base = process.env.RAMIO_PREVIEW_URL ?? 'http://127.0.0.1:5173'
const browser = await chromium.launch({ ...browserOptions() })
const page = await browser.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))
const keys = {
  enabled: 'ניטור אוטומטי פעיל: בדיקת זמינות בערך כל 5 דקות לאתרים פעילים, כשהשרת פועל. מתחיל 5 דקות לאחר הפעלת השרת. סריקות מפורטות מופעלות ידנית.',
  disabled: 'הניטור האוטומטי כבוי בהגדרות השרת. בדיקות ידניות זמינות.',
  unavailable: 'לא ניתן לברר כרגע אם הניטור האוטומטי מופעל.',
}
try {
let liveConfiguration = null
if (process.argv.includes('--live')) {
  const response = await page.request.get(`${base}/api/monitoring`)
  assert.equal(response.status(), 200)
  liveConfiguration = await response.json()
  assert.deepEqual(liveConfiguration, { enabled: true, intervalSeconds: 300, startupDelaySeconds: 300, sweepDelaySeconds: 15 })
  await page.goto(`${base}/websites`, { waitUntil: 'networkidle' })
  await page.locator('.language-picker select').selectOption('he')
  await page.getByText(keys.enabled, { exact: true }).waitFor()
}
let mode = 'enabled'
await page.route('**/api/monitoring', route => mode === 'unavailable'
  ? route.fulfill({ status: 503, json: {} })
  : route.fulfill({ json: { enabled: mode === 'enabled', intervalSeconds: 300, startupDelaySeconds: 300, sweepDelaySeconds: 15 } }))
await page.route('**/api/websites', route => {
  assert.equal(route.request().method(), 'GET', 'UI verification must not write user data')
  return route.fulfill({ json: [] })
})
const checked = []
  for (const state of Object.keys(keys)) {
    mode = state
    for (const [index, language] of ['he', 'en', 'ar', 'ru'].entries()) {
      await page.setViewportSize({ width: index % 2 ? 1440 : 320, height: 1000 })
      await page.goto(`${base}/websites`, { waitUntil: 'networkidle' })
      await page.locator('.language-picker select').selectOption(language)
      const row = translations[keys[state]]
      const expected = language === 'he' ? keys[state] : row[{ en: 0, ar: 1, ru: 2 }[language]]
      await page.getByText(expected, { exact: true }).waitFor()
      assert.equal(await page.locator('html').getAttribute('dir'), ['he', 'ar'].includes(language) ? 'rtl' : 'ltr')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${state}/${language}: overflow`)
      checked.push({ state, language })
    }
  }
  assert.deepEqual(errors, [])
  await writeFile(new URL('../../.tools/day11-monitoring-ui.json', import.meta.url), JSON.stringify({ status: 'PASS', checked, liveConfiguration, pageErrors: errors, userDataWrites: 0 }, null, 2))
  console.log('PASS: automatic monitoring enabled/disabled/unavailable in four languages; RTL/LTR; mobile and desktop; zero user-data writes')
} finally { await browser.close() }
