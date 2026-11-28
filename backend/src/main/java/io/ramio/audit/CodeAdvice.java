package io.ramio.audit;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** AI advice is bounded and located in the submitted source, never execution evidence. */
final class CodeAdvice {
 private static final JsonMapper JSON=JsonMapper.builder().build();
 static JsonNode merge(JsonNode original, JsonNode advice, List<ReviewController.SourceFile> files, String provider) {
  ObjectNode output=(ObjectNode)original.deepCopy();
  output.put("engine","STATIC_PLUS_AI_V1").put("aiAdvisory",true).put("aiProvider",provider);
  output.put("aiSummary",advice.path("summary").asText().substring(0,Math.min(6000,advice.path("summary").asText().length())));
  var findings=(tools.jackson.databind.node.ArrayNode)output.path("findings");
  var seen=new HashSet<String>();int rejected=0,accepted=0;
  JsonNode proposed=advice.path("findings");
  if(proposed.isArray())for(JsonNode item:proposed){
   String name=item.path("file").asText(),detail=item.path("detail").asText().strip(),fix=item.path("fix").asText().strip();
   var source=files.stream().filter(file->file.name().equals(name)).findFirst();
   int line=item.path("line").asInt(-1),column=item.path("column").asInt(-1);
   String[] lines=source.isPresent()?source.get().content().split("\\R",-1):new String[0];
   if(!item.isObject()||source.isEmpty()||!item.path("line").isIntegralNumber()||!item.path("column").isIntegralNumber()||line<1||line>lines.length||column<1||column>lines[line-1].length()+1||detail.isEmpty()||fix.isEmpty()||detail.length()>2000||fix.length()>2000){rejected++;continue;}
   String key=name+"\n"+line+":"+column+"\n"+detail+"\n"+fix;
   if(!seen.add(key)){rejected++;continue;}
   if(accepted>=50||findings.size()>=200){output.put("truncated",true);rejected++;continue;}
   var finding=JSON.createObjectNode();finding.put("file",name).put("line",line).put("column",column).put("severity","WARNING").put("rule","AI_REVIEW").put("detail",detail).put("fix",fix);
   findings.add(finding);accepted++;
  }
  else rejected=1;
  output.put("aiFindingsAccepted",accepted).put("aiFindingsRejected",rejected);
  var summary=JSON.createObjectNode();int errors=0,warnings=0;
  for(JsonNode finding:findings){if(finding.path("severity").asText().equals("ERROR"))errors++;if(finding.path("severity").asText().equals("WARNING"))warnings++;}
  summary.put("errors",errors).put("warnings",warnings);output.set("summary",summary);
  return output;
 }
}
