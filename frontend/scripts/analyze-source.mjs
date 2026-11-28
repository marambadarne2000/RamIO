import {parse} from '@babel/parser'
import {createHash} from 'node:crypto'
export function analyzeSource(input){
 const findings=[],files=[];let truncated=false
 const secrets=[];for(const file of input.files)for(const match of file.content.matchAll(/(?:password|secret|api_?key|access_?token)\s*[:=]\s*['"]([^'"\n]{4,})['"]/gi))secrets.push(match[1])
 const redact=value=>secrets.reduce((text,secret)=>text.split(secret).join('[REDACTED]'),String(value))
 for(const file of input.files){
  const extension=file.name.split('.').at(-1).toLowerCase(),sha256=createHash('sha256').update(file.content).digest('hex'),start=findings.length
  const add=(node,severity,rule,detail,fix,patch=null)=>{if(findings.length>=200){truncated=true;return}findings.push({file:file.name,line:node?.loc?.start?.line??1,column:(node?.loc?.start?.column??0)+1,severity,rule,detail:redact(detail).slice(0,2000),fix,patch})}
  let parsed=true,syntaxChecked=['js','jsx','ts','tsx','mjs','cjs','json'].includes(extension)
  if(extension==='json')try{JSON.parse(file.content)}catch(error){parsed=false;const position=error.message.match(/at position (\d+)/),prefix=position?file.content.slice(0,Number(position[1])):'',lines=prefix.split('\n');add({loc:{start:{line:lines.length,column:lines.at(-1).length}}},'ERROR','JSON_SYNTAX',error.message,'Correct the JSON syntax at the reported location. Do not add comments or trailing commas.')}
  else if(['js','jsx','ts','tsx','mjs','cjs'].includes(extension)){
   let ast
   try{ast=parse(file.content,{sourceType:'unambiguous',errorRecovery:true,plugins:['decorators-legacy',...(['ts','tsx'].includes(extension)?['typescript']:[]),...(['jsx','tsx'].includes(extension)?['jsx']:[])]});for(const error of ast.errors??[]){parsed=false;add({loc:{start:error.loc}},'ERROR','SYNTAX',error.message,'Correct the parser diagnostic, then run the analysis again.')}}
   catch(error){parsed=false;const unsupported=/requires enabling|experimental syntax|Missing.*Plugin/i.test(error.message+' '+error.reasonCode);if(unsupported||error instanceof RangeError)syntaxChecked=false;add({loc:{start:error.loc}},unsupported||error instanceof RangeError?'WARNING':'ERROR',unsupported?'UNSUPPORTED_SYNTAX':error instanceof RangeError?'ANALYZER_LIMIT':'SYNTAX',error.message,unsupported?'This syntax needs project-specific parser configuration; it has not been established as a source defect.':'Correct the syntax or reduce this file and retry.')}
   if(ast){const stack=[ast];let nodes=0;while(stack.length&&++nodes<100000){const node=stack.pop();
    if(node.type==='DebuggerStatement')add(node,'WARNING','DEBUGGER','A debugger statement remains in the source.','Remove the debugger statement from production code.',{start:node.start,end:node.end,replacement:'',requiresReview:true})
    if(node.type==='BinaryExpression'&&['==','!='].includes(node.operator)&&node.left.type!=='NullLiteral'&&node.right.type!=='NullLiteral')add(node,'WARNING','COERCIVE_EQUALITY','Equality performs implicit type conversion.','Verify operand types and prefer strict equality when conversion is not intended.')
    if(node.type==='BinaryExpression'&&['==','===','!=','!=='].includes(node.operator)){
     const literal=node.left.type==='StringLiteral'?node.left:node.right.type==='StringLiteral'?node.right:null,expression=literal===node.left?node.right:node.left
     if(literal&&expression.type==='UnaryExpression'&&expression.operator==='typeof'&&!['undefined','object','boolean','number','bigint','string','symbol','function'].includes(literal.value)){
      const corrected={undefinded:'undefined',undefine:'undefined',bool:'boolean',integer:'number',array:'object'}[literal.value]
      add(node,'ERROR','INVALID_TYPEOF','typeof is compared to a value it can never return.','Use one of the valid typeof results; use Array.isArray for arrays.',corrected&&literal.value!=='array'?{start:literal.start,end:literal.end,replacement:JSON.stringify(corrected),requiresReview:true}:null)
     }
    }
    if(node.type==='CallExpression'&&node.callee?.type==='Identifier'&&node.callee.name==='eval'||node.type==='NewExpression'&&node.callee?.name==='Function')add(node,'WARNING','DYNAMIC_CODE','Dynamic code evaluation was detected. Data flow and exploitability require review.','Replace dynamic evaluation with explicit data parsing and a fixed set of allowed operations.')
    if(node.type==='AssignmentExpression'&&node.left?.type==='MemberExpression'&&!node.left.computed&&['innerHTML','outerHTML'].includes(node.left.property?.name))add(node,'WARNING','HTML_INJECTION','HTML is assigned directly. This is unsafe if the value contains untrusted data.','Use textContent for plain text; if markup is required, sanitize it with an appropriate HTML sanitizer.',node.left.property.name==='innerHTML'?{start:node.left.property.start,end:node.left.property.end,replacement:'textContent',requiresReview:true}:null)
    if(node.type==='IfStatement'&&node.test?.type==='AssignmentExpression')add(node.test,'WARNING','ASSIGNMENT_CONDITION','The condition assigns a value instead of comparing values.','Check whether a comparison was intended; preserve assignment only when intentional and clearly documented.')
    if(node.type==='VariableDeclarator'&&node.id?.type==='Identifier'&&/(?:password|secret|api_?key|access_?token)/i.test(node.id.name)&&node.init?.type==='StringLiteral'&&node.init.value.length>=4)add(node,'WARNING','HARDCODED_CREDENTIAL','A literal is assigned to a credential-like variable. The value is not included in this report.','Move real credentials to an appropriate secret store or environment configuration and rotate any exposed key.')
    if(node.type==='JSXOpeningElement'&&node.name?.name==='img'&&!node.attributes.some(attribute=>attribute.name?.name==='alt'))add(node,'WARNING','IMAGE_ALT','A JSX image lacks an alt attribute.','Provide a meaningful alternative description, or an empty alt for a decorative image.')
    for(const [key,value] of Object.entries(node)){if(['loc','extra','comments','errors','tokens'].includes(key))continue;if(Array.isArray(value)){for(const item of value)if(item&&typeof item.type==='string')stack.push(item)}else if(value&&typeof value.type==='string')stack.push(value)}
   }if(stack.length){truncated=true;add(null,'WARNING','ANALYZER_LIMIT','AST node budget reached.','Split this file and retry.')}}
  }else{parsed=false;add(null,'WARNING','UNSUPPORTED_LANGUAGE','No syntax parser is configured for this file type.','Use the AI review for additional languages, or upload JavaScript, TypeScript, JSX, TSX or JSON. This file has not passed a syntax check.')}
  files.push({name:file.name,sha256,bytes:Buffer.byteLength(file.content),syntaxChecked,parsed,findings:findings.length-start})
 }
 return {engine:'BABEL_AST_V1',createdAt:new Date().toISOString(),scope:'STATIC_SYNTAX_AND_EXPLICIT_RULES',files,findings,truncated,summary:{errors:findings.filter(item=>item.severity==='ERROR').length,warnings:findings.filter(item=>item.severity==='WARNING').length},codeExecuted:false,typeChecking:false,wholeSystemVerified:false}
}
if(process.argv[1]?.endsWith('analyze-source.mjs')){let input='';for await(const chunk of process.stdin){input+=chunk;if(Buffer.byteLength(input)>8000000)throw Error('Input budget exceeded')}process.stdout.write(JSON.stringify(analyzeSource(JSON.parse(input))))}
