package io.ramio.audit;

import io.ramio.storage.WebsiteRepository;
import io.ramio.website.WebsiteManagementService;
import java.net.URI;
import java.net.http.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class SystemScanEndpointTests {
    @LocalServerPort int port;
    @Autowired WebsiteRepository repository;
    @Autowired WebsiteManagementService websites;
    @Autowired JdbcTemplate jdbc;
    static final HttpClient client=HttpClient.newHttpClient();
    long site,report;
    @BeforeEach void setup(){
        assertThat(jdbc.queryForObject("select current_database()",String.class)).isEqualTo("ramio_test");repository.deleteAll();
        site=websites.create("System scan fixture","https://example.com/system-scan").id();
        report=jdbc.queryForObject("INSERT INTO website_audits(website_id,target_revision,url,state,mode,progress) VALUES (?,0,?,'RUNNING','BROWSER',?) RETURNING id",Long.class,site,"https://example.com/system-scan","{\"stage\":\"DISCOVERING\",\"pagesVisited\":2,\"actionsAttempted\":3}");
    }
    @AfterEach void cleanup(){repository.deleteAll();}
    @AfterAll static void close(){client.close();}
    HttpResponse<String> request(String path,String method)throws Exception{return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).method(method,HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString());}
    String base(){return "/api/websites/"+site+"/audit";}
    @Test void progressIsAvailableForLatestAndSelectedScan()throws Exception{
        assertThat(request(base()+"/browser","GET").body()).contains("DISCOVERING","pagesVisited");
        assertThat(request(base()+"/reports/"+report,"GET").body()).contains("DISCOVERING","actionsAttempted");
    }
    @Test void cancellationIsTargetedAndIdempotent()throws Exception{
        var first=request(base()+"/browser/cancel?reportId="+report,"POST");
        assertThat(first.statusCode()).isEqualTo(200);assertThat(first.body()).contains("CANCELLED");
        assertThat(request(base()+"/browser/cancel?reportId="+report,"POST").body()).contains("CANCELLED");
        assertThat(request(base()+"/browser","GET").body()).contains("CANCELLED");
    }
    @Test void anotherWebsiteCannotCancelThisReport()throws Exception{
        long other=websites.create("Other","https://example.com/other-system").id();
        assertThat(request("/api/websites/"+other+"/audit/browser/cancel?reportId="+report,"POST").statusCode()).isEqualTo(404);
        assertThat(jdbc.queryForObject("SELECT state FROM website_audits WHERE id=?",String.class,report)).isEqualTo("RUNNING");
    }
    @Test void cancellationDoesNotOverwriteCompletedReport()throws Exception{
        jdbc.update("UPDATE website_audits SET state='COMPLETED' WHERE id=?",report);
        assertThat(request(base()+"/browser/cancel?reportId="+report,"POST").body()).contains("COMPLETED");
    }
    @Test void cancelledReportCannotBeComparedAsACompletedScan()throws Exception{
        request(base()+"/browser/cancel?reportId="+report,"POST");
        assertThat(request(base()+"/reports/"+report+"/comparison","GET").statusCode()).isEqualTo(409);
    }
    @Test void classificationIsConsistentAcrossHistoryLatestAndArchiveWithoutChangingEvidence()throws Exception{
        String raw="""
          {"mode":"BROWSER","url":"https://example.com/system-scan","failed":44,"passed":0,"limited":true,
           "steps":[{"index":1,"action":"REFRESH","target":"page","afterUrl":"https://example.com/system-scan","outcome":"FAIL","detail":"HTTP 401","screenshot":"private-image-proof"}],
           "executionPlan":[{"id":"test-1","stepIndex":1,"kind":"REFRESH","page":"https://example.com/system-scan","selector":"document","expected":"PAGE_VISIBLE","observed":"HTTP 401","status":"FAIL"}],
           "findings":[{"outcome":"FAIL","rule":"HTTP","page":"https://example.com/system-scan","location":"document","detail":"HTTP 401"}]}
          """;
        jdbc.update("UPDATE website_audits SET state='COMPLETED',report=? WHERE id=?",raw,report);
        var json=tools.jackson.databind.json.JsonMapper.builder().build();
        var latest=json.readTree(request(base()+"/browser","GET").body());
        var archived=json.readTree(request(base()+"/reports/"+report,"GET").body());
        var historyResponse=request(base()+"/history","GET");var history=json.readTree(historyResponse.body());
        assertThat(latest.path("report").path("assessment").path("summary").path("DEFECT").asInt()).isZero();
        assertThat(archived.path("report").path("assessment").path("summary").path("AUTH_REQUIRED").asInt()).isEqualTo(1);
        assertThat(history.get(0).path("assessment").path("summary")).isEqualTo(archived.path("report").path("assessment").path("summary"));
        assertThat(historyResponse.body()).doesNotContain("private-image-proof");
        assertThat(jdbc.queryForObject("SELECT report FROM website_audits WHERE id=?",String.class,report)).isEqualTo(raw);
    }
    @Test void legacyNullStepsDoNotBreakClassifiedHistory()throws Exception{
        jdbc.update("UPDATE website_audits SET state='COMPLETED',report=? WHERE id=?","{\"findings\":[],\"steps\":null}",report);
        assertThat(request(base()+"/history","GET").statusCode()).isEqualTo(200);
    }
}
