package io.ramio.audit;
import java.util.Map;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
final class ReviewSchemas {
 private static final JsonMapper JSON=JsonMapper.builder().build();
 static JsonNode forData(Object data){return data instanceof Map<?,?> map&&map.containsKey("request")?requirements():code();}
 private static JsonNode requirements(){return JSON.readTree("""
 {"type":"object","additionalProperties":false,"required":["summary","criteria"],"properties":{
 "summary":{"type":"string","maxLength":400},
 "criteria":{"type":"array","minItems":1,"maxItems":2,"uniqueItems":true,"items":{
 "type":"object","additionalProperties":false,"required":["title","description","pagePath","assessment","evidenceIds","steps"],"properties":{
 "title":{"type":"string","minLength":1,"maxLength":120},"description":{"type":"string","minLength":1,"maxLength":1000},
 "pagePath":{"type":"string","pattern":"^/","maxLength":1000},
 "assessment":{"type":"string","enum":["SUPPORTED","CONTRADICTED","INSUFFICIENT_EVIDENCE"]},
 "evidenceIds":{"type":"array","maxItems":4,"items":{"type":"string","maxLength":80}},
 "steps":{"type":"array","minItems":1,"maxItems":4,"items":{
 "type":"object","additionalProperties":false,"required":["action","selector","value","expectation","expectedSelector","expected","timeoutMs"],"properties":{
 "action":{"type":"string","enum":["ASSERT","CLICK","FILL"]},
 "selector":{"type":"string","minLength":1,"maxLength":300},
 "value":{"type":["string","null"],"maxLength":200},
 "expectation":{"type":"string","enum":["VISIBLE","HIDDEN","TEXT","VALUE","URL","EXPANDED","COLLAPSED","CHECKED","UNCHECKED"]},
 "expectedSelector":{"type":"string","minLength":1,"maxLength":300},
 "expected":{"type":["string","null"],"maxLength":500},"timeoutMs":{"type":"integer","const":3000}
 }}}
 }}}
 }}
 """);}
 private static JsonNode code(){return JSON.readTree("""
 {"type":"object","additionalProperties":false,"required":["summary","findings"],"properties":{
 "summary":{"type":"string","maxLength":600},"findings":{"type":"array","maxItems":5,"items":{
 "type":"object","additionalProperties":false,"required":["file","line","column","detail","fix"],"properties":{
 "file":{"type":"string","minLength":1,"maxLength":180},"line":{"type":"integer","minimum":1},"column":{"type":"integer","minimum":1},
 "detail":{"type":"string","minLength":1,"maxLength":800},"fix":{"type":"string","minLength":1,"maxLength":800}
 }}}}}
 """);}
}
