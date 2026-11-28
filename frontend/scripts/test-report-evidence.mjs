import assert from 'node:assert/strict'
import {enrichReport} from '../src/report-evidence.ts'
const step={index:9,action:'INSPECT',target:'BROWSER_IMAGE',afterUrl:'https://fixture.example/page',outcome:'FAIL',detail:'https://fixture.example/missing.png'}
const plan={id:'test-9',kind:'INSPECT',page:step.afterUrl,target:'BROWSER_IMAGE',selector:'#logo',expected:'IMAGE_LOADS',status:'FAIL',reason:'',observed:step.detail,stepIndex:9}
const source={truncatedFindings:10,findings:[],steps:[step],executionPlan:[plan]}
const recovered=enrichReport(source)
assert.equal(source.findings.length,0,'Stored evidence must remain unchanged')
assert.equal(recovered.findings.length,2)
assert.equal(recovered.recoveredEvidence,2)
assert.equal(recovered.truncatedFindings,8)
assert.ok(recovered.findings.some(f=>f.rule==='BROWSER_IMAGE'&&f.location==='#logo'&&f.evidenceStep===9))
assert.deepEqual(enrichReport(recovered),recovered,'Enrichment must be idempotent')
assert.equal(enrichReport({...source,steps:[{...step,outcome:'PASS'}]}).findings.length,0,'Do not invent a failure from a plan without matching failed execution')
assert.equal(enrichReport({...source,executionPlan:[{...plan,stepIndex:null}],steps:[]}).findings.length,0)
assert.equal(enrichReport({...source,truncatedFindings:0}).findings.length,0)
console.log('PASS: recover recorded late failures, retain raw history, deduplicate and never invent unexecuted failures')
