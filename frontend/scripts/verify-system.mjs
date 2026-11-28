import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const exec = promisify(execFile)
const cwd = fileURLToPath(new URL('../', import.meta.url))
const artifacts = new URL('../../.tools/', import.meta.url)
await mkdir(artifacts, { recursive: true })
const scripts = ['verify-browser.mjs', 'verify-history.mjs', 'test-browser-worker.mjs', 'test-system-explorer.mjs', 'test-report-evidence.mjs', 'verify-classification.mjs', 'verify-link-scan.mjs', 'verify-management.mjs', 'verify-manual.mjs', 'verify-audit.mjs', 'verify-browser-audit-ui.mjs', 'verify-monitoring.mjs', 'verify-scan-workspace.mjs', 'verify-solutions.mjs', 'verify-diagnostics.mjs']
scripts.push('test-scenarios.mjs', 'verify-scenarios.mjs')
scripts.push('verify-requirements.mjs')
scripts.push('test-authenticated-scenarios.mjs','test-source-analysis.mjs','verify-test-environment.mjs','verify-advanced-reviews.mjs')
scripts.push('test-coverage-inventory.mjs','test-discovery-catalog.mjs','verify-coverage-ui.mjs')
scripts.push('test-action-observations.mjs','test-action-results.mjs','verify-action-results-ui.mjs')
scripts.push('test-report-images.mjs')
const requested=process.argv.slice(2)
if(requested.some(script=>!scripts.includes(script)))throw Error('Unknown verification suite')
const selected=requested.length?requested:scripts
let results=[]
if(requested.length){try{results=JSON.parse(await readFile(new URL('review-1-10-ui-summary.json',artifacts),'utf8')).results.filter(result=>!selected.includes(result.script))}catch{}}
for (const script of selected) {
  const started = Date.now()
  try {
    const output = await exec(process.execPath, [`scripts/${script}`], { cwd, timeout: 240000, maxBuffer: 2 * 1024 * 1024, windowsHide: true })
    await writeFile(new URL(`review-${script}.log`, artifacts), output.stdout + output.stderr)
    results.push({ script, status: 'PASS', elapsedMs: Date.now() - started })
    console.log(`${script}: PASS`)
  } catch (error) {
    await writeFile(new URL(`review-${script}.log`, artifacts), (error.stdout ?? '') + (error.stderr ?? '') + String(error))
    results.push({ script, status: 'FAIL', elapsedMs: Date.now() - started })
    console.error(`${script}: FAIL (see .tools/review-${script}.log)`)
    // Continue independent suites so the review records all failures.
  }
}
await writeFile(new URL('review-1-10-ui-summary.json', artifacts), JSON.stringify({ completedAt: new Date().toISOString(), complete: results.length === scripts.length, results }, null, 2))
if (results.some(result => result.status !== 'PASS')) process.exitCode = 1
