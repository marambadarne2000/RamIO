import { browserOptions } from './browser-options.mjs'
import { stableSites } from './verification-helpers.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
const base = process.env.RAMIO_PREVIEW_URL ?? 'http://127.0.0.1:5173'
const browser = await chromium.launch({ ...browserOptions() })
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
let id
let publicId
const name = `Manual check QA ${Date.now()}`
const before = await (await page.request.get(`${base}/api/websites`)).json()
const runtimeErrors = []
page.on('pageerror', error => runtimeErrors.push(error.message))
try {
  const publicSite = await page.request.post(`${base}/api/websites`, { data: { name: `Public domain QA ${Date.now()}`, url: `https://shop.super-pharm.co.il/ramio-verification-${Date.now()}` } })
  assert.equal(publicSite.status(), 201, 'The user’s public domain must be accepted without per-domain configuration')
  publicId = (await publicSite.json()).id
  assert.ok((await page.request.delete(`${base}/api/websites/${publicId}`)).ok())
  publicId = undefined
  const blocked = await page.request.post(`${base}/api/websites`, { data: { name: 'Local target', url: 'http://169.254.169.254/' } })
  assert.equal(blocked.status(), 400)
  await page.goto(`${base}/websites`, { waitUntil: 'networkidle' })
  await page.locator('.language-picker select').selectOption('en')
  await page.getByRole('button', { name: 'Add website', exact: true }).click()
  const dialog = page.locator('.management-dialog')
  await dialog.locator('[name=name]').fill(name)
  await dialog.locator('[name=url]').fill(`https://example.com/manual-${Date.now()}`)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  const sites = await (await page.request.get(`${base}/api/websites`)).json()
  id = sites.find(site => site.name === name).id
  const qaRow = page.locator('tbody tr').filter({ has: page.locator(`a.site-identity[href="/websites/${id}"]`) })
  const firstCheck = page.waitForResponse(response => response.url().endsWith(`/api/websites/${id}/checks`) && response.request().method() === 'POST' && response.ok())
  await qaRow.getByRole('button', { name: 'Check now', exact: true }).click()
  await firstCheck
  await qaRow.getByRole('button', { name: 'Check now', exact: true }).waitFor()
  let history = await (await page.request.get(`${base}/api/websites/${id}/checks`)).json()
  assert.equal(history.total, 1)
  assert.ok(['UP', 'DOWN', 'REDIRECT'].includes(history.items[0].status))
  await qaRow.locator('.site-identity').click()
  await page.locator('.history-panel').waitFor()
  await page.getByRole('button', { name: 'Check now', exact: true }).click()
  await page.waitForResponse(response => response.url().endsWith(`/api/websites/${id}/checks`) && response.request().method() === 'POST' && response.ok())
  await page.locator('.history-panel').waitFor()
  history = await (await page.request.get(`${base}/api/websites/${id}/checks`)).json()
  assert.equal(history.total, 2)
  const dashboard = await (await page.request.get(`${base}/api/dashboard`)).json()
  assert.ok(dashboard.checks.totalChecks >= 2)
  await page.goto(base, { waitUntil: 'networkidle' })
  const row = page.locator('tbody tr').filter({ hasText: name })
  await row.getByRole('button', { name: 'Check now', exact: true }).click()
  await page.waitForResponse(response => response.url().endsWith(`/api/websites/${id}/checks`) && response.request().method() === 'POST' && response.ok())
  await page.locator('.success-notice').waitFor()
  await page.locator('.metric-card').first().waitFor()
  history = await (await page.request.get(`${base}/api/websites/${id}/checks`)).json()
  assert.equal(history.total, 3)
  const refreshedDashboard = await (await page.request.get(`${base}/api/dashboard`)).json()
  assert.equal(refreshedDashboard.checks.totalChecks, dashboard.checks.totalChecks + 1)
  assert.ok((await page.locator('.metric-card').nth(1).innerText()).includes(String(refreshedDashboard.checks.totalChecks)))
  await page.goto(`${base}/websites/${id}`, { waitUntil: 'networkidle' })
  await page.locator('.history-panel').waitFor()
  await page.route(`**/api/websites/${id}/checks`, route => route.request().method() === 'POST' ? route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' }) : route.continue())
  await page.getByRole('button', { name: 'Check now', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'busy or unavailable' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Check now', exact: true }).isEnabled(), true)
  await page.unroute(`**/api/websites/${id}/checks`)
  await page.route(`**/api/websites/${id}/checks`, route => route.request().method() === 'POST' ? route.fulfill({ status: 409, contentType: 'application/problem+json', body: '{"code":"WEBSITE_CHANGED"}' }) : route.continue())
  await page.getByRole('button', { name: 'Check now', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'changed during the check' }).waitFor()
  await page.unroute(`**/api/websites/${id}/checks`)
  await page.route(`**/api/websites/${id}/checks`, route => route.request().method() === 'POST' ? route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{"code":"WEBSITE_NOT_FOUND"}' }) : route.continue())
  await page.getByRole('button', { name: 'Check now', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'website was removed' }).waitFor()
  assert.deepEqual(runtimeErrors, [])
  const report = { publicSuperPharmUrlAccepted: true, localTargetRejected: true, manualFromList: true, manualFromDetails: true, manualFromDashboard: true, savedHistory: true, dashboardUpdated: true, serviceErrorAndRetry: true, changedAndRemovedTargetFeedback: true, runtimeErrors: 0 }
  await writeFile(new URL('../../.tools/day09-browser-report.json', import.meta.url), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} finally {
  if (id) assert.ok((await page.request.delete(`${base}/api/websites/${id}`)).ok())
  if (publicId) assert.ok((await page.request.delete(`${base}/api/websites/${publicId}`)).ok())
  const after = await (await page.request.get(`${base}/api/websites`)).json()
  assert.deepEqual(stableSites(after), stableSites(before), 'Existing user data must be preserved')
  await browser.close()
}
