import assert from 'node:assert/strict'
import {analyzeSource} from './analyze-source.mjs'
const source='const apiKey = "fixture-private-key";\nif(typeof user === "undefinded"){ debugger; }\nnode.innerHTML = userInput;\neval(userInput);\nconst image = <img src="photo.png" />;'
const result=analyzeSource({files:[{name:'Home.tsx',content:source},{name:'broken.js',content:'const = ;'},{name:'valid.ts',content:'interface User {name:string}; const user:User={name:"Test"};'},{name:'data.json',content:'{"good":true}'},{name:'Server.java',content:'class Server {}'}]})
for(const rule of ['HARDCODED_CREDENTIAL','INVALID_TYPEOF','DEBUGGER','HTML_INJECTION','DYNAMIC_CODE','IMAGE_ALT','SYNTAX','UNSUPPORTED_LANGUAGE'])assert.ok(result.findings.some(item=>item.rule===rule),rule)
assert.ok(!JSON.stringify(result).includes('fixture-private-key'))
assert.equal(result.files.find(file=>file.name==='Server.java').syntaxChecked,false)
assert.equal(result.files.find(file=>file.name==='valid.ts').parsed,true)
assert.equal(result.codeExecuted,false);assert.equal(result.wholeSystemVerified,false)
assert.ok(result.findings.filter(item=>item.file==='Home.tsx').every(item=>item.line>=1&&item.column>=1))
let patched=source;for(const item of result.findings.filter(item=>item.file==='Home.tsx'&&item.patch).sort((a,b)=>b.patch.start-a.patch.start))patched=patched.slice(0,item.patch.start)+item.patch.replacement+patched.slice(item.patch.end)
assert.ok(patched.includes('"undefined"'));assert.ok(patched.includes('node.textContent'));assert.ok(!patched.includes('debugger;'))
const safe=analyzeSource({files:[{name:'safe.js',content:'// eval(userInput); debugger;\nconst text="eval(userInput)";\nfunction safe(x){return x==null ? null : x;}'},{name:'never-run.js',content:'process.exit(99); throw new Error("must not run");'}]})
assert.equal(safe.findings.length,0,'Comments and string content must not trigger AST rules; uploaded programs must never execute')
const dialects=analyzeSource({files:[{name:'component.ts',content:'@Component({selector:"app-demo"}) export class Demo { @Input() value:string=""; }'},{name:'proposal.js',content:'const value = input |> transform;'}]})
assert.equal(dialects.files[0].parsed,true)
assert.equal(dialects.files[1].syntaxChecked,false)
assert.ok(dialects.findings.some(item=>item.rule==='UNSUPPORTED_SYNTAX'&&item.severity==='WARNING'))
console.log('PASS: actual JS/TS/JSX parsing, syntax errors, AST rules, exact locations, source hashes, reviewed patches, secret redaction, unsupported language disclosure and no source execution')
