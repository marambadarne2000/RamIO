package io.ramio.audit;
import io.ramio.storage.WebsiteRepository;
import io.ramio.website.WebsiteManagementService;
import java.net.*;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class ScenarioEndpointTests {
 @LocalServerPort int port;
 @Autowired JdbcTemplate jdbc;@Autowired WebsiteRepository repository;@Autowired WebsiteManagementService websites;@Autowired AuditJobLock jobs;
 @MockitoBean BrowserAuditEngine browser;
 static final HttpClient client=HttpClient.newHttpClient();final JsonMapper json=JsonMapper.builder().build();long site;
 @BeforeEach void setup()throws Exception{assertThat(jdbc.queryForObject("select current_database()",String.class)).isEqualTo("ramio_test");repository.deleteAll();site=websites.create("Scenario fixture","https://example.com/cases").id();when(browser.scan(anyString(),any(),any(JsonNode.class))).thenAnswer(call->completed(call.getArgument(2)));}
 @AfterEach void cleanup()throws Exception{for(int n=0;n<100;n++){try(var lease=jobs.tryAcquire()){if(lease!=null){repository.deleteAll();return;}}Thread.sleep(20);}fail("Scenario worker did not release its lease");}
 @AfterAll static void close(){client.close();}
 String base(){return "/api/websites/"+site+"/scenarios";}
 HttpResponse<String> request(String path,String method,Object body)throws Exception{return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).header("Content-Type","application/json").method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),HttpResponse.BodyHandlers.ofString());}
 Map<String,Object> input(String name){return new HashMap<>(Map.of("name",name,"startPath","/","targetRevision",websites.snapshot(site).targetRevision(),"steps",List.of(Map.of("action","CLICK","selector","#show","expectation","VISIBLE","expectedSelector","#modal"))));}
 long create(String name)throws Exception{var response=request(base(),"POST",input(name));assertThat(response.statusCode()).isEqualTo(201);return json.readTree(response.body()).path("id").asLong();}
 JsonNode completed(JsonNode snapshot){return json.readTree(json.writeValueAsString(Map.of("mode","BROWSER","scanKind","SCENARIO","scenarioSnapshot",snapshot,"finishedAt","2026-11-20T19:00:00Z","findings",List.of(),"steps",List.of(),"executionPlan",List.of(),"passed",0,"failed",0)));}
 JsonNode waitFor(long id)throws Exception{for(int n=0;n<100;n++){var response=request("/api/websites/"+site+"/audit/reports/"+id,"GET",null);var result=json.readTree(response.body());if(!result.path("state").asText().equals("RUNNING"))return result;Thread.sleep(20);}throw new AssertionError("Scenario did not finish");}
 @Test void createEditListAndDeleteUseVersions()throws Exception{
  long id=create("Open panel");var first=json.readTree(request(base(),"GET",null).body()).get(0);assertThat(first.path("version").asInt()).isEqualTo(1);assertThat(first.path("steps").get(0).path("timeoutMs").asInt()).isEqualTo(3000);
  var update=input("Updated panel");update.put("version",1);var edited=request(base()+"/"+id,"PATCH",update);assertThat(edited.statusCode()).isEqualTo(200);assertThat(json.readTree(edited.body()).path("version").asInt()).isEqualTo(2);
  assertThat(request(base()+"/"+id+"?version=2","DELETE",null).statusCode()).isEqualTo(204);assertThat(json.readTree(request(base(),"GET",null).body()).size()).isZero();
 }
 @Test void malformedDefinitionsAreRejectedBeforeTheyAreSaved()throws Exception{
  for(String path:List.of("https://other.example/","//other.example/","/\\other","relative")){var value=input("Bad path");value.put("startPath",path);assertThat(request(base(),"POST",value).statusCode()).isEqualTo(400);}
  var missing=input("No steps");missing.put("steps",List.of());assertThat(request(base(),"POST",missing).statusCode()).isEqualTo(400);
  var tooMany=input("Too many");tooMany.put("steps",Collections.nCopies(11,Map.of("action","ASSERT","expectation","VISIBLE","expectedSelector","#modal")));assertThat(request(base(),"POST",tooMany).statusCode()).isEqualTo(400);
  for(var step:List.of(Map.of("action","CLICK","expectation","VISIBLE","expectedSelector","#modal"),Map.of("action","ASSERT","expectation","URL","expected","https://other.example/"),Map.of("action","ASSERT","expectation","TEXT","expectedSelector","#modal","expected",""),Map.of("action","ASSERT","expectation","VISIBLE","expectedSelector","#modal","timeoutMs",20000))){var value=input("Bad step");value.put("steps",List.of(step));assertThat(request(base(),"POST",value).statusCode()).isEqualTo(400);}
  assertThat(jdbc.queryForObject("SELECT count(*) FROM website_scenarios",Integer.class)).isZero();
 }
 @Test void anotherWebsiteCannotModifyRunOrDeleteTheScenario()throws Exception{
  long id=create("Private definition"),other=websites.create("Other","https://example.com/other").id();String path="/api/websites/"+other+"/scenarios/"+id;
  var update=input("Wrong owner");update.put("version",1);assertThat(request(path,"PATCH",update).statusCode()).isEqualTo(404);assertThat(request(path+"?version=1","DELETE",null).statusCode()).isEqualTo(404);assertThat(request(path+"/run?version=1","POST",null).statusCode()).isEqualTo(404);
 }
 @Test void staleEditsAndRunsRequireReloadInsteadOfOverwriting()throws Exception{
  long id=create("Versioned");var update=input("Versioned");update.put("version",1);assertThat(request(base()+"/"+id,"PATCH",update).statusCode()).isEqualTo(200);
  assertThat(request(base()+"/"+id,"PATCH",update).statusCode()).isEqualTo(409);assertThat(request(base()+"/"+id+"?version=1","DELETE",null).statusCode()).isEqualTo(409);assertThat(request(base()+"/"+id+"/run?version=1","POST",null).statusCode()).isEqualTo(409);
 }
 @Test void nameUniquenessAndCapacityAreEnforced()throws Exception{
  create("Case0");assertThat(request(base(),"POST",input("case0")).statusCode()).isEqualTo(409);for(int n=1;n<20;n++)create("Case"+n);
  var response=request(base(),"POST",input("Case21"));assertThat(response.statusCode()).isEqualTo(409);assertThat(response.body()).contains("SCENARIO_LIMIT");
 }
 @Test void urlChangesRequireAnExplicitScenarioReview()throws Exception{
  long id=create("Target review");websites.patch(site,new WebsiteManagementService.Patch(null,"https://example.com/new-target",null,true));
  assertThat(json.readTree(request(base(),"GET",null).body()).get(0).path("stale").asBoolean()).isTrue();assertThat(request(base()+"/"+id+"/run?version=1","POST",null).body()).contains("SCENARIO_STALE");
  var update=input("Target review");update.put("version",1);assertThat(json.readTree(request(base()+"/"+id,"PATCH",update).body()).path("stale").asBoolean()).isFalse();
 }
 @Test void runningAuditKeepsTheExactDefinitionEvenIfEditedOrDeleted()throws Exception{
  long id=create("Original workflow");var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
  when(browser.scan(anyString(),any(),any(JsonNode.class))).thenAnswer(call->{entered.countDown();release.await();return completed(call.getArgument(2));});
  long audit;
  try{
   var accepted=request(base()+"/"+id+"/run?version=1","POST",null);assertThat(accepted.statusCode()).isEqualTo(202);audit=json.readTree(accepted.body()).path("id").asLong();assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
   assertThat(request("/api/websites/"+site+"/audit/history","GET",null).body()).contains("Original workflow");
   var update=input("New workflow");update.put("version",1);assertThat(request(base()+"/"+id,"PATCH",update).statusCode()).isEqualTo(200);
  }finally{release.countDown();}
  var finished=waitFor(audit);assertThat(finished.path("state").asText()).isEqualTo("COMPLETED");assertThat(finished.path("report").path("scenarioSnapshot").path("version").asInt()).isEqualTo(1);assertThat(finished.path("report").path("scenarioSnapshot").path("name").asText()).isEqualTo("Original workflow");
  assertThat(request(base()+"/"+id+"?version=2","DELETE",null).statusCode()).isEqualTo(204);assertThat(request("/api/websites/"+site+"/audit/reports/"+audit,"GET",null).statusCode()).isEqualTo(200);
 }
 @Test void deletingAWebsiteCascadesItsScenarioDefinitions()throws Exception{create("Cascade");websites.delete(site);assertThat(jdbc.queryForObject("SELECT count(*) FROM website_scenarios",Integer.class)).isZero();}
 @Test void anEditorThatHasNotSeenTheNewWebsiteCannotRetargetAScenario()throws Exception{long id=create("Guarded");var old=input("Guarded");old.put("version",1);websites.patch(site,new WebsiteManagementService.Patch(null,"https://example.com/newer",null,true));assertThat(request(base()+"/"+id,"PATCH",old).body()).contains("SCENARIO_TARGET_CHANGED");assertThat(json.readTree(request(base()+"/context","GET",null).body()).path("targetRevision").asInt()).isEqualTo(1);}
 @Test void comparisonDoesNotMixDiscoveryOrDifferentScenarioVersions()throws Exception{
  long first=insertReport("SCENARIO",7,1);insertReport("SCENARIO",8,1);insertReport("DISCOVERY",0,0);long version2=insertReport("SCENARIO",7,2);long current=insertReport("SCENARIO",7,1);
  var response=json.readTree(request("/api/websites/"+site+"/audit/reports/"+current+"/comparison","GET",null).body());assertThat(response.path("baselineId").asLong()).isEqualTo(first);
  long current2=insertReport("SCENARIO",7,2);assertThat(json.readTree(request("/api/websites/"+site+"/audit/reports/"+current2+"/comparison","GET",null).body()).path("baselineId").asLong()).isEqualTo(version2);
 }
 long insertReport(String kind,long scenario,long version){String report=json.writeValueAsString(Map.of("mode","BROWSER","scanKind",kind,"scenarioSnapshot",Map.of("id",scenario,"version",version,"name","Fixture"),"findings",List.of()));return jdbc.queryForObject("INSERT INTO website_audits(website_id,target_revision,url,mode,state,report) VALUES (?,0,?,'BROWSER','COMPLETED',?) RETURNING id",Long.class,site,"https://example.com/cases",report);}
}
