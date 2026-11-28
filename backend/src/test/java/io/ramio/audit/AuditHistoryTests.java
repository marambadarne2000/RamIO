package io.ramio.audit;

import io.ramio.storage.WebsiteRepository;
import io.ramio.website.WebsiteManagementService;
import java.net.URI;
import java.net.http.*;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class AuditHistoryTests {
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired WebsiteManagementService websites;
    @Autowired WebsiteRepository repository;
    @Autowired AuditHistoryController historyController;
    static final HttpClient client=HttpClient.newHttpClient();
    final JsonMapper json=JsonMapper.builder().build();
    long id;
    @Test void comparisonExcludesLargeImagesWithoutChangingStoredReports()throws Exception{
        long before=insert("BROWSER","COMPLETED",List.of(issue("same"))),current=insert("BROWSER","COMPLETED",List.of(issue("same")));
        String image="large-original-image-"+"x".repeat(1000000);
        for(long reportId:List.of(before,current)){
            var report=(tools.jackson.databind.node.ObjectNode)json.readTree(jdbc.queryForObject("SELECT report FROM website_audits WHERE id=?",String.class,reportId));
            report.set("screens",json.valueToTree(List.of(Map.of("screenshot",image,"mobileScreenshot",image))));
            report.set("steps",json.valueToTree(List.of(Map.of("index",1,"outcome","PASS","detail","PAGE_RENDERED","screenshot",image,"beforeScreenshot",image))));
            jdbc.update("UPDATE website_audits SET report=? WHERE id=?",report.toString(),reportId);
        }
        String original=jdbc.queryForObject("SELECT md5(report) FROM website_audits WHERE id=?",String.class,current);
        var evidence=(tools.jackson.databind.JsonNode)historyController.comparisonEvidence(id,current).get("report");
        assertThat(evidence.toString()).doesNotContain("large-original-image-");assertThat(evidence.toString().length()).isLessThan(10000);
        var response=get(base()+"/reports/"+current+"/comparison");assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json.readTree(response.body()).path("stillObserved").asInt()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT md5(report) FROM website_audits WHERE id=?",String.class,current)).isEqualTo(original);
    }
    @BeforeEach void setup(){assertThat(jdbc.queryForObject("select current_database()",String.class)).isEqualTo("ramio_test");repository.deleteAll();id=websites.create("History fixture","https://example.com/history").id();}
    @AfterEach void cleanup(){repository.deleteAll();}
    @AfterAll static void close(){client.close();}
    HttpResponse<String> get(String path)throws Exception{return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).GET().build(),HttpResponse.BodyHandlers.ofString());}
    String base(){return "/api/websites/"+id+"/audit";}
    Map<String,String> issue(String location){return Map.of("outcome","FAIL","rule","HTTP","page","https://example.com/","location",location,"detail","HTTP 404");}
    long insert(String mode,String state,List<?> findings){
        String report=json.writeValueAsString(Map.of("passed",2,"failed",findings.size(),"warnings",0,"skipped",0,"limited",true,"finishedAt","2026-11-19T18:00:00Z","findings",findings));
        return jdbc.queryForObject("INSERT INTO website_audits(website_id,target_revision,url,state,mode,report) VALUES (?,0,? ,?,?,?) RETURNING id",Long.class,id,"https://example.com/history",state,mode,report);
    }
    @Test void historyReturnsBoundedMetadataInStableOrderAndSeparatesModes()throws Exception{
        long last=0;for(int n=0;n<23;n++)last=insert("BROWSER","COMPLETED",List.of(issue("item"+n)));
        insert("STATIC","COMPLETED",List.of());
        var response=get(base()+"/history");assertThat(response.statusCode()).isEqualTo(200);
        var entries=json.readTree(response.body());assertThat(entries.size()).isEqualTo(20);
        assertThat(entries.get(0).path("id").asLong()).isEqualTo(last);
        assertThat(entries.get(0).has("report")).isFalse();
        assertThat(entries.get(0).path("failed").asInt()).isEqualTo(1);
        assertThat(entries.get(0).path("limited").asBoolean()).isTrue();
        assertThat(json.readTree(get(base()+"/history?mode=STATIC").body()).size()).isEqualTo(1);
    }
    @Test void selectedReportRetainsItsEvidenceAfterNewerScan()throws Exception{
        long first=insert("BROWSER","COMPLETED",List.of(issue("old")));
        insert("BROWSER","COMPLETED",List.of(issue("new")));
        var response=get(base()+"/reports/"+first);assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).contains("old").doesNotContain("\"location\":\"new\"");
    }
    @Test void reportCannotBeReadThroughAnotherWebsite()throws Exception{
        long report=insert("BROWSER","COMPLETED",List.of());
        long other=websites.create("Other","https://example.com/other").id();
        assertThat(get("/api/websites/"+other+"/audit/reports/"+report).statusCode()).isEqualTo(404);
        assertThat(get("/api/websites/"+other+"/audit/reports/"+report+"/comparison").statusCode()).isEqualTo(404);
    }
    @Test void comparesSameModeWithoutCallingAbsentFindingsResolved()throws Exception{
        long baseline=insert("BROWSER","COMPLETED",List.of(issue("same"),issue("absent")));
        insert("STATIC","COMPLETED",List.of(issue("irrelevant")));
        long current=insert("BROWSER","COMPLETED",List.of(issue("same"),issue("new")));
        var result=json.readTree(get(base()+"/reports/"+current+"/comparison").body());
        assertThat(result.path("baselineId").asLong()).isEqualTo(baseline);
        assertThat(result.path("newlyObserved").asInt()).isEqualTo(1);
        assertThat(result.path("stillObserved").asInt()).isEqualTo(1);
        assertThat(result.path("notObserved").asInt()).isEqualTo(1);
        assertThat(result.has("resolved")).isFalse();
    }
    @Test void firstCompletedScanHasNoBaseline()throws Exception{
        long report=insert("BROWSER","COMPLETED",List.of());
        assertThat(get(base()+"/reports/"+report+"/comparison").body()).contains("\"hasBaseline\":false");
    }
    @Test void trackingTokensDoNotCreateFakeNewIssuesButBusinessQueryChangesDo()throws Exception{
        var original=new java.util.HashMap<>(issue("img#logo"));original.put("page","https://example.com/?ray=first&filter=open");
        insert("BROWSER","COMPLETED",List.of(original));
        var repeated=new java.util.HashMap<>(original);repeated.put("page","https://example.com/?ray=second&filter=open");
        long current=insert("BROWSER","COMPLETED",List.of(repeated));
        var result=json.readTree(get(base()+"/reports/"+current+"/comparison").body());
        assertThat(result.path("stillObserved").asInt()).isEqualTo(1);
        assertThat(result.path("newlyObserved").asInt()).isZero();
        repeated.put("page","https://example.com/?ray=third&filter=closed");
        long changed=insert("BROWSER","COMPLETED",List.of(repeated));
        assertThat(json.readTree(get(base()+"/reports/"+changed+"/comparison").body()).path("newlyObserved").asInt()).isEqualTo(1);
        assertThat(get(base()+"/reports/"+current).body()).contains("ray=second");
    }
    @Test void incompleteReportCannotBeCompared()throws Exception{
        long report=insert("BROWSER","FAILED",List.of());
        assertThat(get(base()+"/reports/"+report+"/comparison").statusCode()).isEqualTo(409);
    }
    @Test void invalidModeAndMissingWebsiteHaveClearErrors()throws Exception{
        assertThat(get(base()+"/history?mode=INVALID").statusCode()).isEqualTo(400);
        assertThat(get("/api/websites/999999999/audit/history").statusCode()).isEqualTo(404);
    }
}
