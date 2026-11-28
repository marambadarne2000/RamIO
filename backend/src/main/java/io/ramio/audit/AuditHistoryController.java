package io.ramio.audit;

import io.ramio.website.WebsiteManagementService;
import io.ramio.website.WebsiteProblemException;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/websites/{websiteId}/audit")
public class AuditHistoryController {
    private final JdbcTemplate jdbc;
    private final WebsiteManagementService websites;
    private final JsonMapper json=JsonMapper.builder().build();
    public AuditHistoryController(JdbcTemplate jdbc,WebsiteManagementService websites){this.jdbc=jdbc;this.websites=websites;}

    @GetMapping("/history")
    @Transactional(readOnly=true,timeout=5,isolation=Isolation.REPEATABLE_READ)
    public List<Map<String,Object>> history(@PathVariable Long websiteId,@RequestParam(defaultValue="BROWSER") String mode) {
        websites.get(websiteId);
        if(!Set.of("BROWSER","STATIC").contains(mode))throw WebsiteProblemException.invalid("Mode must be BROWSER or STATIC.");
        return jdbc.query("""
            WITH recent AS MATERIALIZED (
              SELECT id,state,mode,url,started_at,report::jsonb AS data,scenario_request::jsonb AS requested_scenario
              FROM website_audits WHERE website_id=? AND mode=? ORDER BY id DESC LIMIT 20
            )
            SELECT id,state,mode,url,started_at,
              data->>'finishedAt' AS finished_at,data->'passed' AS passed,data->'failed' AS failed,
              data->'warnings' AS warnings,data->'skipped' AS skipped,data->'limited' AS limited,
              COALESCE(data#>>'{scenarioSnapshot,name}',requested_scenario->>'name') AS scenario_name,COALESCE(data#>>'{scenarioSnapshot,version}',requested_scenario->>'version') AS scenario_version,
              CASE WHEN data IS NULL THEN NULL ELSE jsonb_build_object(
                'url',url,'scanKind',data->'scanKind','passed',data->'passed','skipped',data->'skipped','limited',data->'limited',
                'truncatedFindings',data->'truncatedFindings','findings',data->'findings',
                'executionPlan',data->'executionPlan',
                'steps',COALESCE((SELECT jsonb_agg(s - ARRAY['screenshot','beforeScreenshot']) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data->'steps')='array' THEN data->'steps' ELSE '[]'::jsonb END) AS s),'[]'::jsonb)
              ) END AS assessment_input
            FROM recent ORDER BY id DESC
            """,(rs,row)->{
                Map<String,Object> value=new LinkedHashMap<>();
                for(String field:List.of("id","state","mode","url"))value.put(field,rs.getObject(field));
                value.put("startedAt",rs.getTimestamp("started_at").toInstant());
                value.put("finishedAt",rs.getString("finished_at"));
                value.put("scenarioName",rs.getString("scenario_name"));value.put("scenarioVersion",rs.getString("scenario_version"));
                for(String field:List.of("passed","failed","warnings","skipped","limited")){
                    String raw=rs.getString(field);value.put(field,raw==null?null:json.readTree(raw));
                }
                String assessment=rs.getString("assessment_input");value.put("assessment",assessment==null?null:AuditAssessment.build(json.readTree(assessment)));
                return value;
            },websiteId,mode);
    }

    @GetMapping("/reports/{reportId}")
    @Transactional(readOnly=true,timeout=5,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> report(@PathVariable Long websiteId,@PathVariable Long reportId) {
        websites.get(websiteId);
        return load(websiteId,reportId);
    }
    private Map<String,Object> load(Long websiteId,Long reportId){
        var rows=jdbc.query("SELECT id,state,mode,url,started_at,report,progress,scenario_request FROM website_audits WHERE website_id=? AND id=?",(rs,row)->{
            Map<String,Object> value=new LinkedHashMap<>();
            value.put("id",rs.getLong("id"));value.put("state",rs.getString("state"));value.put("mode",rs.getString("mode"));
            value.put("url",rs.getString("url"));value.put("startedAt",rs.getTimestamp("started_at").toInstant());
            value.put("scenarioRequest",rs.getString("scenario_request")==null?null:json.readTree(rs.getString("scenario_request")));
            value.put("report",rs.getString("report")==null?null:AuditAssessment.present(json.readTree(rs.getString("report"))));value.put("progress",rs.getString("progress")==null?null:json.readTree(rs.getString("progress")));return value;
        },websiteId,reportId);
        if(rows.isEmpty())throw new WebsiteProblemException(org.springframework.http.HttpStatus.NOT_FOUND,"AUDIT_NOT_FOUND","The report does not exist for this website.");
        return rows.getFirst();
    }

    @GetMapping("/reports/{reportId}/comparison")
    @Transactional(readOnly=true,timeout=5,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> compare(@PathVariable Long websiteId,@PathVariable Long reportId){
        websites.get(websiteId);
        var current=comparisonEvidence(websiteId,reportId);
        if(!"COMPLETED".equals(current.get("state")))throw WebsiteProblemException.conflict("AUDIT_NOT_COMPLETED","Only completed scans can be compared.");
        var previous=jdbc.queryForList("""
            SELECT id FROM website_audits
            WHERE website_id=? AND mode=? AND target_revision=? AND id<? AND state='COMPLETED'
              AND COALESCE(report::jsonb->>'scanKind','DISCOVERY')=?
              AND COALESCE(report::jsonb#>>'{scenarioSnapshot,id}','')=?
              AND COALESCE(report::jsonb#>>'{scenarioSnapshot,version}','')=?
            ORDER BY id DESC LIMIT 1
            """,Long.class,websiteId,current.get("mode"),current.get("targetRevision"),reportId,
            current.get("scanKind"),current.get("scenarioId"),current.get("scenarioVersion"));
        if(previous.isEmpty())return Map.of("hasBaseline",false);
        var before=issues((JsonNode)comparisonEvidence(websiteId,previous.getFirst()).get("report"));
        var after=issues((JsonNode)current.get("report"));
        return Map.of("hasBaseline",true,"scope","CONFIRMED_DEFECTS","baselineId",previous.getFirst(),"newlyObserved",after.stream().filter(v->!before.contains(v)).count(),"stillObserved",after.stream().filter(v->before.contains(v)).count(),"notObserved",before.stream().filter(v->!after.contains(v)).count());
    }
    // Comparisons need classification evidence, never megabytes of screenshots or screen maps.
    Map<String,Object> comparisonEvidence(Long websiteId,Long reportId){
        var rows=jdbc.query("""
            WITH selected AS MATERIALIZED (
              SELECT state,mode,target_revision,report::jsonb AS data FROM website_audits WHERE website_id=? AND id=?
            )
            SELECT state,mode,target_revision,COALESCE(data->>'scanKind','DISCOVERY') AS scan_kind,
              COALESCE(data#>>'{scenarioSnapshot,id}','') AS scenario_id,COALESCE(data#>>'{scenarioSnapshot,version}','') AS scenario_version,
              CASE WHEN data IS NULL THEN NULL ELSE jsonb_build_object(
              'url',data->'url','scanKind',data->'scanKind','limited',data->'limited',
              'passed',data->'passed','skipped',data->'skipped','truncatedFindings',data->'truncatedFindings',
              'findings',data->'findings','executionPlan',data->'executionPlan',
              'steps',COALESCE((SELECT jsonb_agg(s-ARRAY['screenshot','beforeScreenshot'])
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data->'steps')='array' THEN data->'steps' ELSE '[]'::jsonb END) s),'[]'::jsonb)
            ) END AS evidence FROM selected
            """,(rs,row)->{
                Map<String,Object> value=new LinkedHashMap<>();value.put("state",rs.getString("state"));value.put("mode",rs.getString("mode"));value.put("targetRevision",rs.getLong("target_revision"));value.put("scanKind",rs.getString("scan_kind"));value.put("scenarioId",rs.getString("scenario_id"));value.put("scenarioVersion",rs.getString("scenario_version"));
                value.put("report",rs.getString("evidence")==null?null:AuditAssessment.present(json.readTree(rs.getString("evidence"))));return value;
            },websiteId,reportId);
        if(rows.isEmpty())throw new WebsiteProblemException(org.springframework.http.HttpStatus.NOT_FOUND,"AUDIT_NOT_FOUND","The report does not exist for this website.");
        return rows.getFirst();
    }
    private Set<String> issues(JsonNode report){
        Set<String> values=new HashSet<>();
        if(report!=null&&report.path("assessment").has("issues")){
            for(JsonNode finding:report.path("assessment").path("issues"))if(finding.path("category").asText().equals("DEFECT"))values.add(finding.path("id").asText());
            return values;
        }
        if(report!=null&&report.path("findings").isArray())for(JsonNode finding:report.path("findings")){
            if(!finding.path("outcome").asText().equals("PASS"))values.add(json.writeValueAsString(List.of(finding.path("outcome").asText(),finding.path("rule").asText(),identityText(finding.path("page").asText()),identityText(finding.path("location").asText()),identityText(finding.path("detail").asText()))));
        }
        return values;
    }
    private String identityText(String text){
        // Correlation only: the original URL and evidence remain unchanged in stored reports.
        return text.replaceAll("(?i)([?&])(?:ray|gclid|fbclid|cf_chl_tk|__cf_chl_tk|utm_[a-z_]+)=[^&#\\s:]*","$1")
            .replace("?&","?").replaceAll("&{2,}","&").replaceAll("[?&](?=$|[\\s:#)])","");
    }
}
