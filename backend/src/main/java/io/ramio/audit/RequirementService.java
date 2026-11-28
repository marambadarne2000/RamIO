package io.ramio.audit;

import io.ramio.website.*;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class RequirementService {
 public record Input(@NotBlank @Size(max=120) String title,@NotBlank @Size(max=4000) String description,
  @NotBlank @Size(max=1000) String taskPath,@Positive Long scenarioId,@Positive Long scenarioVersion,
  @NotNull @Size(max=10) List<@NotNull @Min(1) @Max(10) Integer> stepNumbers,@Positive Long version,@NotNull @PositiveOrZero Long targetRevision) {}
 private final JdbcTemplate jdbc;private final WebsiteManagementService websites;private final WebsiteCatalogLock lock;
 private final JsonMapper json=JsonMapper.builder().build();
 public RequirementService(JdbcTemplate jdbc,WebsiteManagementService websites,WebsiteCatalogLock lock){this.jdbc=jdbc;this.websites=websites;this.lock=lock;}
 private Map<String,Object> load(long website,long id){
  var rows=jdbc.query("SELECT * FROM website_requirements WHERE website_id=? AND id=?",(rs,n)->{
   Map<String,Object> out=new LinkedHashMap<>();for(String key:List.of("id","title","description","version"))out.put(key,rs.getObject(key));
   out.put("taskPath",rs.getString("task_path"));out.put("targetRevision",rs.getLong("target_revision"));out.put("scenarioId",rs.getObject("scenario_id"));out.put("scenarioVersion",rs.getObject("scenario_version"));out.put("stepNumbers",json.readTree(rs.getString("step_numbers")));out.put("updatedAt",rs.getTimestamp("updated_at").toInstant());return out;
  },website,id);
  if(rows.isEmpty())throw new WebsiteProblemException(HttpStatus.NOT_FOUND,"REQUIREMENT_NOT_FOUND","Requirement not found for this website.");return rows.getFirst();
 }
 @Transactional(timeout=5)
 public Map<String,Object> save(long website,Long id,Input input){
  lock.acquire();var target=websites.snapshot(website);
  if(input.targetRevision()==null||input.targetRevision()!=target.targetRevision())throw WebsiteProblemException.conflict("REQUIREMENT_TARGET_CHANGED","Review the current website before saving.");
  String path=input.taskPath().trim();try{var uri=URI.create(path);if(!path.startsWith("/")||path.startsWith("//")||path.contains("\\")||uri.isAbsolute()||uri.getRawAuthority()!=null||path.chars().anyMatch(Character::isISOControl))throw new IllegalArgumentException();}catch(IllegalArgumentException error){throw WebsiteProblemException.invalid("Task path must remain on the saved website.");}
  if(id!=null)load(website,id);
  if(id==null&&jdbc.queryForObject("SELECT count(*) FROM website_requirements WHERE website_id=?",Integer.class,website)>=100)throw WebsiteProblemException.conflict("REQUIREMENT_LIMIT","At most 100 requirements per website.");
  if(new HashSet<>(input.stepNumbers()).size()!=input.stepNumbers().size())throw WebsiteProblemException.invalid("Each acceptance step must be unique.");
  if(input.scenarioId()==null){if(input.scenarioVersion()!=null||!input.stepNumbers().isEmpty())throw WebsiteProblemException.invalid("Unmapped requirements cannot declare scenario steps.");}
  else{
   var scenarios=jdbc.queryForList("SELECT version,target_revision,definition FROM website_scenarios WHERE website_id=? AND id=?",website,input.scenarioId());
   if(scenarios.isEmpty())throw WebsiteProblemException.invalid("Scenario must belong to this website.");
   var scenario=scenarios.getFirst();
   if(input.scenarioVersion()==null||((Number)scenario.get("version")).longValue()!=input.scenarioVersion()||((Number)scenario.get("target_revision")).longValue()!=target.targetRevision())throw WebsiteProblemException.conflict("REQUIREMENT_SCENARIO_CHANGED","Review the current scenario version.");
   int count=json.readTree((String)scenario.get("definition")).path("steps").size();
   if(input.stepNumbers().isEmpty()||input.stepNumbers().stream().anyMatch(n->n>count))throw WebsiteProblemException.invalid("Choose existing acceptance steps.");
  }
  String steps=json.writeValueAsString(input.stepNumbers().stream().sorted().toList());
  if(id==null)id=jdbc.queryForObject("INSERT INTO website_requirements(website_id,target_revision,title,description,task_path,scenario_id,scenario_version,step_numbers) VALUES (?,?,?,?,?,?,?,?) RETURNING id",Long.class,website,target.targetRevision(),input.title().trim(),input.description().trim(),path,input.scenarioId(),input.scenarioVersion(),steps);
  else if(input.version()==null||jdbc.update("UPDATE website_requirements SET title=?,description=?,task_path=?,scenario_id=?,scenario_version=?,step_numbers=?,target_revision=?,version=version+1,updated_at=now() WHERE website_id=? AND id=? AND version=?",input.title().trim(),input.description().trim(),path,input.scenarioId(),input.scenarioVersion(),steps,target.targetRevision(),website,id,input.version())!=1)throw WebsiteProblemException.conflict("REQUIREMENT_CHANGED","Reload the requirement before saving.");
  return load(website,id);
 }
 @Transactional(timeout=5)
 public void delete(long website,long id,long version){lock.acquire();websites.get(website);load(website,id);if(version<1)throw WebsiteProblemException.invalid("A positive version is required.");if(jdbc.update("DELETE FROM website_requirements WHERE website_id=? AND id=? AND version=?",website,id,version)!=1)throw WebsiteProblemException.conflict("REQUIREMENT_CHANGED","The requirement changed before deletion.");}
 /** Called within ScenarioService's repeatable-read snapshot transaction. */
 public List<Map<String,Object>> snapshot(long website,long scenario,long version,long revision){
  return jdbc.queryForList("SELECT id FROM website_requirements WHERE website_id=? AND scenario_id=? AND scenario_version=? AND target_revision=? ORDER BY id",Long.class,website,scenario,version,revision).stream().map(id->load(website,id)).toList();
 }
 @Transactional(readOnly=true,timeout=10,isolation=Isolation.REPEATABLE_READ)
 public Map<String,Object> overview(long website){
  var target=websites.snapshot(website);
  var scenarios=jdbc.queryForList("SELECT id,version,target_revision FROM website_scenarios WHERE website_id=?",website);
  // Never load screenshot bodies for coverage summaries.
  var audits=jdbc.query("""
   SELECT id,state,started_at,COALESCE(scenario_request::jsonb,report::jsonb->'scenarioSnapshot') AS snapshot,
    CASE WHEN report IS NULL THEN NULL ELSE jsonb_build_object('scanKind',report::jsonb->'scanKind','executionPlan',report::jsonb->'executionPlan','findings','[]'::jsonb,
     'steps',COALESCE((SELECT jsonb_agg(s-ARRAY['screenshot','beforeScreenshot']) FROM jsonb_array_elements(COALESCE(report::jsonb->'steps','[]'::jsonb)) s),'[]'::jsonb)) END AS evidence
   FROM website_audits WHERE website_id=? AND target_revision=? AND scenario_request IS NOT NULL ORDER BY id DESC LIMIT 20
   """,(rs,n)->{
    Map<String,Object> value=new LinkedHashMap<>();value.put("id",rs.getLong("id"));value.put("state",rs.getString("state"));value.put("startedAt",rs.getTimestamp("started_at").toInstant());value.put("snapshot",json.readTree(rs.getString("snapshot")));value.put("evidence",rs.getString("evidence")==null?null:json.readTree(rs.getString("evidence")));return value;
   },website,target.targetRevision());
  var rows=jdbc.queryForList("SELECT id FROM website_requirements WHERE website_id=? ORDER BY id",Long.class,website).stream().map(id->{
   var value=load(website,id);String status="NOT_CHECKED",reason="NO_MATCHING_RUN";Map<String,Object> evidence=null;
   var scenario=scenarios.stream().filter(s->Objects.equals(s.get("id"),value.get("scenarioId"))).findFirst().orElse(null);
   if(((Number)value.get("targetRevision")).longValue()!=target.targetRevision()){status="OUTDATED";reason="TARGET_CHANGED";}
   else if(value.get("scenarioId")==null){status="UNMAPPED";reason="NO_SCENARIO";}
   else if(scenario==null||!Objects.equals(scenario.get("version"),value.get("scenarioVersion"))||((Number)scenario.get("target_revision")).longValue()!=target.targetRevision()){status="OUTDATED";reason="SCENARIO_CHANGED";}
   else for(var audit:audits){
    var snapshot=(JsonNode)audit.get("snapshot");boolean matches=false;
    for(var requirement:snapshot.path("requirements"))if(requirement.path("id").asLong()==id&&requirement.path("version").asLong()==((Number)value.get("version")).longValue())matches=true;
    if(!matches)continue;
    evidence=new LinkedHashMap<>();evidence.put("auditId",audit.get("id"));evidence.put("state",audit.get("state"));evidence.put("startedAt",audit.get("startedAt"));evidence.put("scenarioVersion",snapshot.path("version").asLong());
    reason="RUN_"+audit.get("state");
    if("COMPLETED".equals(audit.get("state"))&&audit.get("evidence")!=null){
     JsonNode report=(JsonNode)audit.get("evidence");var assessment=json.readTree(json.writeValueAsString(AuditAssessment.build(report)));var verdicts=assessment.path("planVerdicts");boolean all=true,failed=false;List<Map<String,Object>> criteria=new ArrayList<>();
     for(var number:(JsonNode)value.get("stepNumbers")){String planId="scenario-"+number.asInt();String verdict=verdicts.path(planId).asText("NOT_CHECKED");all&=verdict.equals("PASS");failed|=verdict.equals("DEFECT");criteria.add(Map.of("step",number.asInt(),"verdict",verdict));}
     status=failed?"FAIL":all?"PASS":"NOT_CHECKED";reason="EXPLICIT_CRITERIA";evidence.put("criteria",criteria);
    }
    break;
   }
   value.put("status",status);value.put("reason",reason);value.put("evidence",evidence);return value;
  }).toList();
  Map<String,Long> summary=new LinkedHashMap<>();for(String key:List.of("PASS","FAIL","NOT_CHECKED","UNMAPPED","OUTDATED"))summary.put(key,rows.stream().filter(row->key.equals(row.get("status"))).count());
  return Map.of("websiteUrl",target.url(),"targetRevision",target.targetRevision(),"evaluatedAt",java.time.Instant.now(),"requirements",rows,"summary",summary,"scope","DECLARED_ACCEPTANCE_CRITERIA");
 }
}
