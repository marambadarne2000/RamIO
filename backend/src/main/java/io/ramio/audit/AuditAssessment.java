package io.ramio.audit;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Read-only interpretation of recorded evidence. Never changes persisted observations or claims site-wide health. */
public final class AuditAssessment {
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private AuditAssessment() {}
    public static JsonNode present(JsonNode report){
        if(report==null||report.isNull())return report;
        ObjectNode copy=(ObjectNode)report.deepCopy();
        copy.set("assessment",JSON.readTree(JSON.writeValueAsString(build(report))));return copy;
    }
    private static String text(JsonNode node,String key){return node.path(key).asText("");}
    private static Iterable<JsonNode> array(JsonNode node,String key){return node.path(key).isArray()?node.path(key):List.of();}
    private static String url(String value){
        String normalized=value.replaceAll("(?i)([?&])(?:ray|gclid|fbclid|cf_chl_tk|__cf_chl_tk|utm_[a-z_]+)=[^&#\\s]*","$1").replace("?&","?").replaceAll("&{2,}","&").replaceAll("[?&](?=$|#)","");
        int hash=normalized.indexOf('#');return hash<0?normalized:normalized.substring(0,hash);
    }
    private static String origin(String value){try{URI u=URI.create(value);return u.getScheme()+"://"+u.getAuthority();}catch(Exception ignored){return value;}}
    private static String locationKey(String rule,String location){return rule.equals("BROWSER_LAYOUT")?location.replaceFirst("^viewport\\s+",""):location;}
    private static String category(String outcome,String rule,String detail){return category(outcome,rule,detail,null);}
    private static String category(String outcome,String rule,String detail,Integer observedStatus){
        if(outcome.equals("PENDING")||outcome.equals("RUNNING"))return "NOT_CHECKED";
        if(detail.startsWith("INCONCLUSIVE")||detail.contains("ERR_FAILED")||detail.contains("through validated network bridge")||rule.equals("LIMIT"))return "SCANNER_ERROR";
        Integer status=observedStatus;
        // Only structured navigation status or an HTTP finding is HTTP evidence.
        // Customer text, assertion values and console messages may mention HTTP codes.
        if(status==null&&(rule.equals("HTTP")||rule.equals("BROWSER_STEP"))&&detail.matches("HTTP\\s*[:=]?\\s*[1-5][0-9]{2}"))status=Integer.valueOf(detail.replaceAll("\\D",""));
        boolean executionReason=Set.of("BROWSER_ACTION","BROWSER_INTERACTION","SCENARIO_ASSERTION","BROWSER_STEP","BROWSER_SCOPE").contains(rule);
        if(Objects.equals(status,401)||executionReason&&detail.matches("AUTH_REQUIRED(?::.*)?"))return "AUTH_REQUIRED";
        if(Objects.equals(status,403)||Objects.equals(status,429)||rule.equals("BROWSER_PROTECTION")||executionReason&&detail.equals("SCENARIO_ACCESS_BLOCKED"))return "ACCESS_LIMITED";
        if(outcome.equals("SKIP"))return "NOT_CHECKED";
        if(status!=null&&status>=400&&status<=599)return outcome.equals("PASS")?"WARNING":"DEFECT";
        if(detail.startsWith("EXPECTATION_MET_WITH_PENDING_REQUESTS")||detail.startsWith("EMPTY_DOCUMENT"))return "NOT_CHECKED";
        if("PASS".equals(outcome))return "PASS";
        if(detail.contains("ANCHOR_TARGET_MISSING"))return "WARNING";
        if(Set.of("INPUT_LABEL","IMAGE_ALT","TITLE","H1","DESCRIPTION","LANG","VIEWPORT","SECURITY_HEADER","BROWSER_LAYOUT").contains(rule))return "WARNING";
        if(outcome.equals("SKIP")||Set.of("BROWSER_ACTION","BROWSER_SCOPE","RESOURCE_REDIRECT","UNAVAILABLE").contains(rule)||detail.contains("UNVERIFIED")||detail.contains("NO_OBSERVABLE_CHANGE"))return "NOT_CHECKED";
        if(outcome.equals("FAIL")&&(rule.equals("SCENARIO_ASSERTION")||rule.equals("BROWSER_VALIDATION")||detail.contains("ARIA_STATE_DID_NOT_CHANGE")||detail.contains("STATE_NOT_CHANGED")||detail.contains("VALUE_NOT_CHANGED")||detail.contains("TAB_SELECTION_CHECKED")))return "DEFECT";
        return "WARNING";
    }
    private static String id(String key){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8))).substring(0,24);}catch(Exception error){throw new IllegalStateException(error);}}
    private static final class Group {
        final Map<String,Object> value=new LinkedHashMap<>();
        final Set<String> pages=new LinkedHashSet<>(),locations=new LinkedHashSet<>();
        final Set<Integer> steps=new LinkedHashSet<>();
        int occurrences;
        Group(String key,String category,String rule,String page,String location,String detail){value.put("id",id(key));value.put("category",category);value.put("rule",rule);value.put("page",page);value.put("location",location);value.put("detail",detail);}
        void add(String page,String location,Integer step){occurrences++;pages.add(page);locations.add(location);if(step!=null)steps.add(step);}
        Map<String,Object> output(){value.put("occurrences",occurrences);value.put("pages",pages);value.put("locations",locations);value.put("stepIndexes",steps);return value;}
    }
    private static void add(Map<String,Group> groups,String classification,String rule,String page,String location,String detail,String expected,Integer step){
        if(classification.equals("PASS"))return;
        String code=detail.contains("ANCHOR_TARGET_MISSING")?"ANCHOR_TARGET_MISSING":rule;
        String key;
        if(classification.equals("AUTH_REQUIRED")||classification.equals("ACCESS_LIMITED"))key=classification+"|"+url(page);
        else if(code.equals("ANCHOR_TARGET_MISSING"))key=classification+"|ANCHOR|"+expected;
        else if((location.equals("document")||rule.equals("BROWSER_STEP"))&&detail.matches("(?s).*HTTP\\s*[:=]?\\s*[45][0-9]{2}\\b.*"))key=classification+"|HTTP|"+url(page)+"|"+detail.replaceAll("(?s).*HTTP\\s*[:=]?\\s*([45][0-9]{2})\\b.*","$1");
        else if(classification.equals("SCANNER_ERROR"))key=classification+"|"+origin(page)+"|"+rule+"|"+(detail.contains("ERR_FAILED")?"RESOURCE_UNAVAILABLE":detail.contains("through validated network bridge")?"BRIDGE_UNAVAILABLE":detail.contains("INCONCLUSIVE")?"INCONCLUSIVE":code);
        else if(classification.equals("NOT_CHECKED")&&rule.equals("BROWSER_NETWORK"))key=classification+"|"+origin(page)+"|"+rule+"|"+location+"|"+detail.split(":",2)[0];
        else if(classification.equals("NOT_CHECKED"))key=classification+"|"+url(page)+"|"+rule+"|"+detail.split(":",2)[0];
        else key=classification+"|"+rule+"|"+url(page)+"|"+location+"|"+detail;
        Group group=groups.computeIfAbsent(key,ignored->new Group(key,classification,rule,page,location,detail));group.add(page,location,step);
    }
    public static Map<String,Object> build(JsonNode report){
        Map<String,Group> groups=new LinkedHashMap<>();
        Map<Integer,JsonNode> steps=new HashMap<>();
        Map<String,String> stepVerdicts=new LinkedHashMap<>(),planVerdicts=new LinkedHashMap<>();
        Set<Integer> coveredSteps=new HashSet<>();Set<String> coveredLocations=new HashSet<>();
        int passed=0,notChecked=0;
        boolean hasPlan=report.path("executionPlan").isArray();
        for(JsonNode step:array(report,"steps"))steps.put(step.path("index").asInt(),step);
        for(JsonNode plan:array(report,"executionPlan")){
            String outcome=text(plan,"status"),kind=text(plan,"kind"),page=text(plan,"page"),location=text(plan,"selector"),expected=text(plan,"expected");
            String rule=kind.equals("INSPECT")?text(plan,"target"):kind.equals("SCENARIO")?"SCENARIO_ASSERTION":kind.equals("MOBILE")?"BROWSER_LAYOUT":kind.equals("VALIDATE")?(expected.equals("CONTROL_VALUE_CHANGE")?"BROWSER_INTERACTION":"BROWSER_VALIDATION"):"BROWSER_INTERACTION";
            String detail=text(plan,"observed");if(detail.isEmpty())detail=text(plan,"reason");
            Integer index=plan.path("stepIndex").isNumber()?plan.path("stepIndex").asInt():null;
            JsonNode step=index==null?null:steps.get(index);
            boolean mismatch=step!=null&&(!text(step,"planId").isEmpty()&&!text(step,"planId").equals(text(plan,"id"))||!text(step,"selector").isEmpty()&&!location.isEmpty()&&!text(step,"selector").equals(location));
            // A plan flag without execution evidence cannot prove a functional defect.
            Integer observedStatus=step!=null&&step.path("httpStatus").isIntegralNumber()?step.path("httpStatus").asInt():null;
            String classification=mismatch?"SCANNER_ERROR":category(outcome,rule,detail,observedStatus);
            if((classification.equals("DEFECT")&&(step==null||!text(step,"outcome").equals("FAIL")))||(classification.equals("PASS")&&(step==null||!text(step,"outcome").equals("PASS"))))classification="NOT_CHECKED";
            if(mismatch)detail="EVIDENCE_MISMATCH: The recorded step does not belong to this plan item or selector.";
            if(classification.equals("PASS"))passed++;
            if(Set.of("NOT_CHECKED","AUTH_REQUIRED","ACCESS_LIMITED","SCANNER_ERROR").contains(classification))notChecked++;
            planVerdicts.put(text(plan,"id"),classification);
            // Quarantine contradictory linkage; do not count the same orphaned evidence as a second defect.
            if(index!=null){coveredSteps.add(index);stepVerdicts.put(String.valueOf(index),classification);}
            coveredLocations.add(url(page)+"|"+locationKey(rule,location)+"|"+rule);
            coveredLocations.add(url(page)+"|"+location+"|BROWSER_ACTION");
            add(groups,classification,rule,page,location,detail,expected,index);
        }
        // Non-plan navigation failures and redirects remain distinct from functional assertions.
        for(JsonNode step:array(report,"steps")){
            int index=step.path("index").asInt();if(coveredSteps.contains(index))continue;
            String detail=text(step,"detail"),classification=category(text(step,"outcome"),"BROWSER_STEP",detail,step.path("httpStatus").isIntegralNumber()?step.path("httpStatus").asInt():null);
            stepVerdicts.put(String.valueOf(index),classification);
            add(groups,classification,"BROWSER_STEP",text(step,"afterUrl"),text(step,"selector"),detail,"",index);
        }
        for(JsonNode finding:array(report,"findings")){
            String rule=text(finding,"rule"),page=text(finding,"page"),location=text(finding,"location"),detail=text(finding,"detail"),outcome=text(finding,"outcome");
            if(rule.equals("BROWSER_STEP")&&!steps.isEmpty())continue;
            if(coveredLocations.contains(url(page)+"|"+locationKey(rule,location)+"|"+rule))continue;
            String classification=category(outcome,rule,detail);
            if(report.path("scanKind").asText().equals("SCENARIO")&&rule.equals("HTTP")&&classification.equals("DEFECT"))classification="WARNING";
            add(groups,classification,rule,page,location,detail,"",null);
        }
        if(report.path("truncatedFindings").asInt()>0)add(groups,"SCANNER_ERROR","EVIDENCE_LIMIT",text(report,"url"),"report","Original diagnostic list was capped; recorded execution evidence is retained","",null);
        if(!hasPlan){passed=report.path("passed").asInt();notChecked=report.path("skipped").asInt();}
        Map<String,Object> summary=new LinkedHashMap<>();
        for(String name:List.of("DEFECT","WARNING","AUTH_REQUIRED","ACCESS_LIMITED","SCANNER_ERROR"))summary.put(name,groups.values().stream().filter(group->name.equals(group.value.get("category"))).count());
        summary.put("NOT_CHECKED",notChecked);summary.put("PASS",passed);
        Map<String,Object> output=new LinkedHashMap<>();output.put("version",1);output.put("summary",summary);
        output.put("issues",groups.values().stream().map(Group::output).toList());output.put("stepVerdicts",stepVerdicts);output.put("planVerdicts",planVerdicts);
        output.put("scopeStatus",report.path("limited").asBoolean()||notChecked>0||report.path("truncatedFindings").asInt()>0?"PARTIAL":"CHECKED_SCOPE");
        output.put("siteHealthVerified",false);return output;
    }
}
