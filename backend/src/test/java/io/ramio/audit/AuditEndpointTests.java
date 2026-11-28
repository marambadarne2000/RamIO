package io.ramio.audit;

import io.ramio.storage.WebsiteRepository;
import io.ramio.website.WebsiteManagementService;
import java.net.URI;
import java.net.http.*;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuditEndpointTests {
    @LocalServerPort int port;
    @Autowired WebsiteManagementService websites;
    @Autowired WebsiteRepository repository;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean AuditScanner scanner;
    @Autowired BrowserAuditEngine browser;
    @Autowired AuditJobLock jobs;
    @Autowired io.ramio.website.WebsiteCatalogLock catalog;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;
    static final HttpClient client=HttpClient.newHttpClient();
    @BeforeEach void clean(){repository.deleteAll();}
    @AfterEach void waitForJobLease() throws Exception {
        for(int attempt=0;attempt<100;attempt++){try(var lease=jobs.tryAcquire()){if(lease!=null)return;}Thread.sleep(20);}
        fail("Audit lease was not released after the test");
    }
    @AfterAll static void close(){client.close();}
    @Test void activeEndpointReportsLiveOwnerAndDoesNotInvalidateItsJob() throws Exception {
        var release=new CountDownLatch(1);
        when(scanner.scan(anyString())).thenAnswer(call->{release.await();return new AuditScanner.Report(call.getArgument(0),Instant.now(),0,0,0,0,0,0,null,false,List.of());});
        long id=websites.create("Active fixture","https://example.com/active-status").id();
        try {
            assertThat(request(id,"POST").statusCode()).isEqualTo(202);
            var response=client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/audits/active")).GET().build(),HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(response.body()).contains("\"running\":true", "Active fixture", "\"mode\":\"STATIC\"");
            assertThat(request(id,"GET").body()).contains("RUNNING");
        } finally { release.countDown(); }
    }
    @Test void activeEndpointRecoversOrphanWithoutWaitingForAnotherStartRequest() throws Exception {
        long id=websites.create("Orphan fixture","https://example.com/orphan-status").id();
        jdbc.update("INSERT INTO website_audits(website_id,target_revision,url,state,mode) VALUES (?,0,?,'RUNNING','STATIC')",id,"https://example.com/orphan-status");
        var response=client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/audits/active")).GET().build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).contains("\"running\":false");
        assertThat(request(id,"GET").body()).contains("FAILED");
    }
    HttpResponse<String> request(long id,String method) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/websites/"+id+"/audit")).method(method,HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString());
    }
    @Test void scanIsAsynchronousPersistedAndDeletedWithTargetHistory() throws Exception {
        var release=new CountDownLatch(1);
        when(scanner.scan(anyString())).thenAnswer(call->{release.await();return new AuditScanner.Report(call.getArgument(0),Instant.now(),1,1,1,1,0,0,50.0,false,List.of(new AuditScanner.Finding("FAIL","TITLE",call.getArgument(0),"head > title","")));});
        long id=websites.create("Audit","https://example.com/audit").id();
        try {
            assertThat(request(id,"POST").statusCode()).isEqualTo(202);
            assertThat(request(id,"GET").body()).contains("RUNNING");
            assertThat(request(id,"POST").statusCode()).isEqualTo(503);
        } finally {release.countDown();}
        String body="";
        for(int attempt=0;attempt<100;attempt++){body=request(id,"GET").body();if(body.contains("COMPLETED"))break;Thread.sleep(20);}
        assertThat(body).contains("COMPLETED","TITLE","50.0");
        assertThat(jdbc.queryForObject("select count(*) from website_audits where website_id=?",Integer.class,id)).isEqualTo(1);
        websites.patch(id,new WebsiteManagementService.Patch(null,"https://example.com/new",null,true));
        assertThat(request(id,"GET").body()).contains("NOT_STARTED");
        websites.delete(id);
        assertThat(request(id,"GET").statusCode()).isEqualTo(404);
        assertThat(jdbc.queryForObject("select count(*) from website_audits",Integer.class)).isZero();
    }
    @Test void secondServerDoesNotInvalidateOrOverlapALiveScan() throws Exception {
        var release=new CountDownLatch(1);
        when(scanner.scan(anyString())).thenAnswer(call->{release.await();return new AuditScanner.Report(call.getArgument(0),Instant.now(),0,1,0,0,1,0,null,false,List.of());});
        long id=websites.create("Shared audit","https://example.com/shared-audit").id();
        AuditService second=null;
        try {
            assertThat(request(id,"POST").statusCode()).isEqualTo(202);
            second=new AuditService(jdbc,websites,scanner,browser,jobs,catalog,transactionManager);
            assertThat(request(id,"GET").body()).contains("RUNNING");
            AuditService other=second;
            assertThatThrownBy(()->other.start(id)).isInstanceOf(io.ramio.check.MonitoringBusyException.class);
            assertThat(jdbc.queryForObject("select count(*) from website_audits where website_id=?",Integer.class,id)).isEqualTo(1);
        }finally{release.countDown();if(second!=null)second.close();}
        for(int attempt=0;attempt<100;attempt++){if(request(id,"GET").body().contains("COMPLETED"))break;Thread.sleep(20);}
        assertThat(request(id,"GET").body()).contains("COMPLETED");
        try(var lease=jobs.tryAcquire()){assertThat(lease).isNotNull();}
        websites.delete(id);
    }
    @Test void changingTargetDuringScanCannotRestoreAnOldReport() throws Exception {
        var release=new CountDownLatch(1);
        var finished=new CountDownLatch(1);
        when(scanner.scan(anyString())).thenAnswer(call->{try{release.await();return new AuditScanner.Report(call.getArgument(0),Instant.now(),0,0,0,0,0,0,null,false,List.of());}finally{finished.countDown();}});
        long id=websites.create("Changing audit","https://example.com/old-audit").id();
        try {
            assertThat(request(id,"POST").statusCode()).isEqualTo(202);
            websites.patch(id,new WebsiteManagementService.Patch(null,"https://example.com/new-audit",null,true));
        }finally{release.countDown();}
        assertThat(finished.await(3,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
        // Wait for worker persistence and lease release, not just the scanner callback.
        boolean released=false;
        for(int attempt=0;attempt<100;attempt++){try(var lease=jobs.tryAcquire()){if(lease!=null){released=true;break;}}Thread.sleep(20);}
        assertThat(released).isTrue();
        assertThat(request(id,"GET").body()).contains("NOT_STARTED");
        assertThat(jdbc.queryForObject("select count(*) from website_audits where website_id=?",Integer.class,id)).isZero();
        websites.delete(id);
    }
    @Test void interruptedWorkIsRecoveredOnlyWhenNoLiveWorkerOwnsTheDatabaseLease() throws Exception {
        long id=websites.create("Interrupted audit","https://example.com/interrupted-audit").id();
        jdbc.update("INSERT INTO website_audits(website_id,target_revision,url,state) SELECT id,target_revision,url,'RUNNING' FROM websites WHERE id=?",id);
        var restarted=new AuditService(jdbc,websites,scanner,browser,jobs,catalog,transactionManager);
        try { assertThat(request(id,"GET").body()).contains("FAILED"); }
        finally { restarted.close();websites.delete(id); }
    }
    @Test void failureBeforeEnqueueDoesNotLeakTheWorkerSlotOrDatabaseLease() throws Exception {
        assertThat(request(Long.MAX_VALUE,"POST").statusCode()).isEqualTo(404);
        try(var lease=jobs.tryAcquire()){assertThat(lease).isNotNull();}
        when(scanner.scan(anyString())).thenAnswer(call->new AuditScanner.Report(call.getArgument(0),Instant.now(),0,0,0,0,0,0,null,false,List.of()));
        long id=websites.create("After failure","https://example.com/after-failure").id();
        assertThat(request(id,"POST").statusCode()).isEqualTo(202);
        for(int attempt=0;attempt<100;attempt++){if(request(id,"GET").body().contains("COMPLETED"))break;Thread.sleep(20);}
        assertThat(request(id,"GET").body()).contains("COMPLETED");
        websites.delete(id);
    }
    @Test void workerCannotOverwriteAJobAlreadyMarkedFailedByRecovery() throws Exception {
        var release=new CountDownLatch(1);
        when(scanner.scan(anyString())).thenAnswer(call->{release.await();return new AuditScanner.Report(call.getArgument(0),Instant.now(),0,0,0,0,0,0,null,false,List.of());});
        long id=websites.create("Recovered audit","https://example.com/recovered-audit").id();
        try {
            assertThat(request(id,"POST").statusCode()).isEqualTo(202);
            jdbc.update("UPDATE website_audits SET state='FAILED' WHERE website_id=?",id);
        }finally{release.countDown();}
        waitForJobLease();
        assertThat(request(id,"GET").body()).contains("FAILED");
        websites.delete(id);
    }
    @Test void temporaryRecoveryFailureDoesNotPreventServiceStartupOrLeakTheSlot() {
        var unavailable=mock(AuditJobLock.class);
        when(unavailable.tryAcquire()).thenThrow(new org.springframework.jdbc.CannotGetJdbcConnectionException("private-db-diagnostic"));
        var degraded=new AuditService(jdbc,websites,scanner,browser,unavailable,catalog,transactionManager);
        try {
            assertThatThrownBy(()->degraded.start(1L)).isInstanceOf(org.springframework.jdbc.CannotGetJdbcConnectionException.class);
            assertThatThrownBy(()->degraded.start(1L)).isInstanceOf(org.springframework.jdbc.CannotGetJdbcConnectionException.class);
        }finally{degraded.close();}
    }
}
