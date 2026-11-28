import assert from 'node:assert/strict'
import {trimTimelineImages} from './report-images.mjs'
const report={steps:[{index:1,outcome:'FAIL',detail:'Measured failure',beforeScreenshot:'x'.repeat(3000),screenshot:'x'.repeat(3000),screenshotEvidence:{before:{status:'SAVED'},after:{status:'SAVED'}}}],findings:[{detail:'original evidence'}],passed:0,failed:1,limited:false}
trimTimelineImages(report,1000)
assert.equal(report.steps[0].beforeScreenshot,null);assert.equal(report.steps[0].screenshot,null)
assert.equal(report.steps[0].screenshotEvidence.before.reason,'REPORT_SIZE_BUDGET');assert.equal(report.steps[0].screenshotEvidence.after.reason,'REPORT_SIZE_BUDGET')
assert.equal(report.failed,1);assert.equal(report.steps[0].detail,'Measured failure');assert.equal(report.findings[0].detail,'original evidence');assert.equal(report.limited,true)
const small={steps:[{screenshot:'image'}],limited:false};trimTimelineImages(small);assert.equal(small.steps[0].screenshot,'image');assert.equal(small.limited,false)
console.log('PASS: report image limits preserve measurements, record omission reasons, and retain images when within budget')
