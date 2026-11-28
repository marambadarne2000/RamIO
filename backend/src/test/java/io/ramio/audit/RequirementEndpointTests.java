package io.ramio.audit;
import io.ramio.website.*;
import io.ramio.storage.WebsiteRepository;
import java.net.*;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class RequirementEndpointTests {
 @LocalServerPort int port;@Autowired JdbcTemplate jdbc;@Autowired WebsiteRepository repository;@Autowired WebsiteManagementService websites;@Autowired ScenarioService scenarios;
 final JsonMapper json=JsonMapper.builder().build();static final HttpClient client=HttpClient.newHttpClient();long site,scenario;
 @BeforeEach void setup(){assertThat(jdbc.queryForObject("select current_database()",String.class)).isEqualTo("ramio_test");repository.deleteAll();site=websites.create("Requirements fixture","https://example.com/").id();scenario=((Number)scenarios.save(site,null,new ScenarioService.Input("Panel","/",List.of(new ScenarioService.Step(ScenarioService.Action.CLICK,"#open",null,ScenarioService.Expectation.VISIBLE,"#modal",null,500),new ScenarioService.Step(ScenarioService.Action.ASSERT,"",null,ScenarioService.Expectation.TEXT,"#modal","Ready",500)),null,0L)).get("id")).longValue();}
 @AfterEach void cleanup(){repository.deleteAll();}@AfterAll static void close(){client.close();}
 String base(){return "/api/websites/"+site+"/requirements";}
 HttpResponse<String> request(String path,String method,Object input)throws Exception{return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).header("Content-Type","application/json").method(method,input==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.writeValueAsString(input))).build(),HttpResponse.BodyHandlers.ofString());}
 Map<String,Object> input(){return new HashMap<>(Map.of("title","Panel opens","description","Clicking opens a visible panel with Ready text.","taskPath","/panel","targetRevision",0,"scenarioId",scenario,"scenarioVersion",1,"stepNumbers",List.of(1,2)));}
 long create()throws Exception{var response=request(base(),"POST",input());assertThat(response.statusCode()).isEqualTo(201);return json.readTree(response.body()).path("id").asLong();}
 JsonNode overview()throws Exception{var response=request(base(),"GET",null);assertThat(response.statusCode()).isEqualTo(200);return json.readTree(response.body());}
 JsonNode row()throws Exception{return overview().path("requirements").get(0);}
 long audit(String state,String first,String second){
  var snapshot=scenarios.snapshot(site,scenario,1);var plans=new ArrayList<Map<String,Object>>();var steps=new ArrayList<Map<String,Object>>();
  for(int n=1;n<=2;n++){String outcome=n==1?first:second;plans.add(Map.of("id","scenario-"+n,"kind","SCENARIO","page","https://example.com/","target","#modal","selector","#modal","expected","USER_ASSERTION: expected","status",outcome,"stepIndex",n+1));steps.add(Map.of("index",n+1,"planId","scenario-"+n,"action","ASSERT","outcome",outcome,"detail",outcome.equals("FAIL")?"USER_EXPECTATION_NOT_MET: fixture":"USER_EXPECTATION_MET: fixture","screenshot","data:image/jpeg;base64,PRIVATE_IMAGE"));}
  String report=json.writeValueAsString(Map.of("scanKind","SCENARIO","scenarioSnapshot",snapshot,"executionPlan",plans,"steps",steps,"findings",List.of()));
  return jdbc.queryForObject("INSERT INTO website_audits(website_id,target_revision,url,mode,state,report,scenario_request) VALUES (?,0,'https://example.com/','BROWSER',?,?,?) RETURNING id",Long.class,site,state,state.equals("COMPLETED")?report:null,json.writeValueAsString(snapshot));
 }
 @Test void crudUsesOptimisticVersionsAndRetainsDescriptions()throws Exception{
  long id=create();assertThat(row().path("status").asText()).isEqualTo("NOT_CHECKED");var update=input();update.put("version",1);update.put("description","<script>literal text</script>");assertThat(request(base()+"/"+id,"PATCH",update).statusCode()).isEqualTo(200);assertThat(row().path("description").asText()).isEqualTo("<script>literal text</script>");assertThat(request(base()+"/"+id,"PATCH",update).statusCode()).isEqualTo(409);assertThat(request(base()+"/"+id+"?version=1","DELETE",null).statusCode()).isEqualTo(409);assertThat(request(base()+"/"+id+"?version=2","DELETE",null).statusCode()).isEqualTo(204);
 }
 @Test void unmappedRequirementsAreNotClaimedAsTested()throws Exception{var value=input();value.remove("scenarioId");value.remove("scenarioVersion");value.put("stepNumbers",List.of());assertThat(request(base(),"POST",value).statusCode()).isEqualTo(201);assertThat(row().path("status").asText()).isEqualTo("UNMAPPED");}
 @Test void onlyAllLinkedCriteriaPassingProvesMappedAcceptance()throws Exception{create();long id=audit("COMPLETED","PASS","PASS");var result=row();assertThat(result.path("status").asText()).isEqualTo("PASS");assertThat(result.path("evidence").path("auditId").asLong()).isEqualTo(id);assertThat(overview().toString()).doesNotContain("PRIVATE_IMAGE");}
 @Test void failedCriterionOverridesPassingCriteriaAndLatestRunOverridesOldSuccess()throws Exception{create();audit("COMPLETED","PASS","PASS");audit("COMPLETED","PASS","FAIL");assertThat(row().path("status").asText()).isEqualTo("FAIL");audit("CANCELLED","PASS","PASS");assertThat(row().path("status").asText()).isEqualTo("NOT_CHECKED");assertThat(row().path("evidence").path("state").asText()).isEqualTo("CANCELLED");}
 @Test void skippedOrUnsupportedResultsAreNotAcceptanceSuccess()throws Exception{create();audit("COMPLETED","PASS","SKIP");assertThat(row().path("status").asText()).isEqualTo("NOT_CHECKED");}
 @Test void changingRequirementInvalidatesOldProofAndDoesNotRewriteArchivedSnapshot()throws Exception{long id=create(),report=audit("COMPLETED","PASS","PASS");String before=jdbc.queryForObject("SELECT scenario_request FROM website_audits WHERE id=?",String.class,report);var update=input();update.put("version",1);update.put("description","New acceptance text");assertThat(request(base()+"/"+id,"PATCH",update).statusCode()).isEqualTo(200);assertThat(row().path("status").asText()).isEqualTo("NOT_CHECKED");assertThat(jdbc.queryForObject("SELECT scenario_request FROM website_audits WHERE id=?",String.class,report)).isEqualTo(before);audit("COMPLETED","PASS","PASS");assertThat(row().path("status").asText()).isEqualTo("PASS");}
 @Test void scenarioChangeAndDeletionInvalidateMappingWithoutDeletingHistory()throws Exception{create();long report=audit("COMPLETED","PASS","PASS");jdbc.update("UPDATE website_scenarios SET version=2 WHERE id=?",scenario);assertThat(row().path("status").asText()).isEqualTo("OUTDATED");scenarios.delete(site,scenario,2);assertThat(row().path("status").asText()).isEqualTo("UNMAPPED");assertThat(jdbc.queryForObject("SELECT scenario_request FROM website_audits WHERE id=?",String.class,report)).contains("Panel opens");}
 @Test void targetChangesRequireExplicitReviewBeforeNewMapping()throws Exception{long id=create();websites.patch(site,new WebsiteManagementService.Patch(null,"https://example.com/new",null,true));assertThat(row().path("status").asText()).isEqualTo("OUTDATED");var value=input();value.put("version",1);assertThat(request(base()+"/"+id,"PATCH",value).body()).contains("REQUIREMENT_TARGET_CHANGED");}
 @Test void anotherWebsiteCannotReadModifyDeleteOrLinkRequirement()throws Exception{long id=create(),other=websites.create("Other","https://example.com/other").id();assertThat(json.readTree(request("/api/websites/"+other+"/requirements","GET",null).body()).path("requirements").size()).isZero();var value=input();value.put("version",1);assertThat(request("/api/websites/"+other+"/requirements/"+id,"PATCH",value).statusCode()).isEqualTo(404);value.put("targetRevision",websites.snapshot(other).targetRevision());assertThat(request("/api/websites/"+other+"/requirements","POST",value).statusCode()).isEqualTo(400);assertThat(request("/api/websites/"+other+"/requirements/"+id+"?version=1","DELETE",null).statusCode()).isEqualTo(404);}
 @Test void invalidPathsStepsVersionsAndOversizedInputsAreRejected()throws Exception{
  for(String path:List.of("https://other.example/","//other.example/","/\\other","relative")){var value=input();value.put("taskPath",path);assertThat(request(base(),"POST",value).statusCode()).isEqualTo(400);}
  for(var numbers:List.of(List.of(),List.of(1,1),List.of(3),List.of(0),List.of(11))){var value=input();value.put("stepNumbers",numbers);assertThat(request(base(),"POST",value).statusCode()).isEqualTo(400);}
  var value=input();value.put("scenarioVersion",2);assertThat(request(base(),"POST",value).statusCode()).isEqualTo(409);value=input();value.put("description","x".repeat(4001));assertThat(request(base(),"POST",value).statusCode()).isEqualTo(400);
 }
 @Test void requirementCapacityAndWebsiteCascadeAreEnforced()throws Exception{for(int n=0;n<100;n++)create();assertThat(request(base(),"POST",input()).body()).contains("REQUIREMENT_LIMIT");repository.deleteAll();assertThat(jdbc.queryForObject("SELECT count(*) FROM website_requirements",Integer.class)).isZero();}
}
