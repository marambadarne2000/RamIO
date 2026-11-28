package io.ramio.audit;

import io.ramio.website.WebsiteManagementService;
import io.ramio.website.WebsiteCatalogLock;
import io.ramio.website.WebsiteSnapshot;
import io.ramio.check.MonitoringBusyException;
import java.util.Map;
import java.util.concurrent.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import jakarta.annotation.PreDestroy;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AuditService {
    private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(AuditService.class);
    private final JdbcTemplate jdbc;
    private final WebsiteManagementService websites;
    private final AuditScanner scanner;
    private final BrowserAuditEngine browser;
    private final AuditJobLock jobs;
    private final WebsiteCatalogLock catalog;
    private final TransactionTemplate transactions;
    private final JsonMapper json=JsonMapper.builder().build();
    private final Semaphore slot=new Semaphore(1);
    private final ExecutorService worker=Executors.newSingleThreadExecutor(Thread.ofVirtual().name("ramio-audit-",0).factory());
    public AuditService(JdbcTemplate jdbc,WebsiteManagementService websites,AuditScanner scanner,BrowserAuditEngine browser,
                        AuditJobLock jobs,WebsiteCatalogLock catalog,PlatformTransactionManager transactionManager) {
        this.jdbc=jdbc;this.websites=websites;this.scanner=scanner;this.browser=browser;
        this.jobs=jobs;this.catalog=catalog;this.transactions=new TransactionTemplate(transactionManager);
        this.transactions.setTimeout(5);
        // A second verification server must never invalidate a live job owned by another process.
        try(var lease=jobs.tryAcquire()) { if(lease!=null) recoverInterrupted(); }
        catch(org.springframework.dao.DataAccessResourceFailureException | org.springframework.dao.QueryTimeoutException temporaryFailure) {
            // Recovery is retried under the same lease on the next start request.
            log.warn("Audit recovery deferred after {}",temporaryFailure.getClass().getSimpleName());
        }
    }
    private void recoverInterrupted() { jdbc.update("UPDATE website_audits SET state='FAILED' WHERE state='RUNNING'"); }
    private record Queued(long id,WebsiteSnapshot target,ScenarioService.Snapshot scenario,Map<String,String> secrets) {}
    public Map<String,Object> start(Long websiteId) { return start(websiteId,false); }
    public Map<String,Object> startBrowser(Long websiteId) { return start(websiteId,true); }
    public Map<String,Object> startBrowserScenario(Long websiteId,ScenarioService.Snapshot scenario){return start(websiteId,true,scenario);}
    public Map<String,Object> startBrowserScenario(Long websiteId,ScenarioService.Snapshot scenario,Map<String,String> secrets){return start(websiteId,true,scenario,secrets);}
    private Map<String,Object> start(Long websiteId,boolean browserMode) {
        return start(websiteId,browserMode,null);
    }
    private Map<String,Object> start(Long websiteId,boolean browserMode,ScenarioService.Snapshot scenario) {
        return start(websiteId,browserMode,scenario,Map.of());
    }
    private Map<String,Object> start(Long websiteId,boolean browserMode,ScenarioService.Snapshot scenario,Map<String,String> secrets) {
        if(!slot.tryAcquire()) throw new MonitoringBusyException();
        AuditJobLock.Lease acquired=null;
        Queued queued=null;
        try {
            acquired=jobs.tryAcquire();
            if(acquired==null) throw new MonitoringBusyException();
            var lease=acquired;
            queued=transactions.execute(status->{
                catalog.acquire();
                var target=websites.snapshot(websiteId);
                if(scenario!=null&&"TEST_ENVIRONMENT".equals(scenario.profile().mode())&&!"https".equalsIgnoreCase(java.net.URI.create(target.url()).getScheme()))throw io.ramio.website.WebsiteProblemException.invalid("Authenticated testing requires an HTTPS test environment.");
                if(scenario!=null&&(scenario.targetRevision()!=target.targetRevision()||jdbc.queryForObject("SELECT count(*) FROM website_scenarios WHERE website_id=? AND id=? AND version=? AND target_revision=?",Integer.class,websiteId,scenario.id(),scenario.version(),target.targetRevision())!=1))throw io.ramio.website.WebsiteProblemException.conflict("SCENARIO_CHANGED","The scenario changed before execution; reload it.");
                recoverInterrupted();
                jdbc.update("DELETE FROM website_audits WHERE website_id=? AND state<>'RUNNING' AND id NOT IN (SELECT id FROM website_audits WHERE website_id=? ORDER BY id DESC LIMIT 19)",websiteId,websiteId);
                long id=jdbc.queryForObject("INSERT INTO website_audits(website_id,target_revision,url,state,mode,scenario_request) VALUES (?,?,?,'RUNNING',?,?) RETURNING id",Long.class,websiteId,target.targetRevision(),target.url(),browserMode?"BROWSER":"STATIC",scenario==null?null:json.writeValueAsString(scenario));
                return new Queued(id,target,scenario,new java.util.HashMap<>(secrets));
            });
            var job=queued;
            worker.submit(()->{
                try {
                    java.util.function.Predicate<tools.jackson.databind.JsonNode> progress=value->jdbc.update("UPDATE website_audits SET progress=? WHERE id=? AND state='RUNNING' AND EXISTS (SELECT 1 FROM websites w WHERE w.id=website_id AND w.target_revision=website_audits.target_revision)",json.writeValueAsString(value),job.id)>0;
                    Object report=browserMode?(job.scenario==null?browser.scan(job.target.url(),progress):"TEST_ENVIRONMENT".equals(job.scenario.profile().mode())?browser.scan(job.target.url(),progress,json.readTree(json.writeValueAsString(job.scenario)),job.secrets):browser.scan(job.target.url(),progress,json.readTree(json.writeValueAsString(job.scenario)))):scanner.scan(job.target.url());
                    int saved=jdbc.update("UPDATE website_audits SET state='COMPLETED',report=? WHERE id=? AND state='RUNNING' AND EXISTS (SELECT 1 FROM websites w WHERE w.id=website_id AND w.target_revision=website_audits.target_revision)",json.writeValueAsString(report),job.id);
                    if(saved==0) jdbc.update("UPDATE website_audits SET state='FAILED' WHERE id=? AND state='RUNNING'",job.id);
                } catch(Exception exception) { jdbc.update("UPDATE website_audits SET state='FAILED' WHERE id=? AND state='RUNNING'",job.id); }
                finally { job.secrets.clear();lease.close();slot.release(); }
            });
        } catch(RuntimeException exception) {
            try { if(queued!=null) jdbc.update("UPDATE website_audits SET state='FAILED' WHERE id=? AND state='RUNNING'",queued.id); }
            finally { if(queued!=null)queued.secrets.clear();if(acquired!=null) acquired.close();slot.release(); }
            throw exception;
        }
        return Map.of("id",queued.id,"state","RUNNING","url",queued.target.url());
    }
    public Map<String,Object> active() {
        var rows=jdbc.queryForList("SELECT a.website_id,a.mode,w.name FROM website_audits a JOIN websites w ON w.id=a.website_id WHERE a.state='RUNNING' ORDER BY a.id LIMIT 1");
        if(rows.isEmpty()) { try(var lease=jobs.tryAcquire()){return lease==null?Map.of("running",true,"phase","FINISHING"):Map.of("running",false);} }
        try(var lease=jobs.tryAcquire()) {
            if(lease!=null) { recoverInterrupted(); return Map.of("running",false); }
        }
        var row=rows.getFirst();
        return Map.of("running",true,"websiteId",row.get("website_id"),"name",row.get("name"),"mode",row.get("mode"));
    }
    public Map<String,Object> latest(Long websiteId) { return latest(websiteId,false); }
    public Map<String,Object> cancelBrowser(Long websiteId,Long reportId){
        websites.get(websiteId);
        var rows=jdbc.queryForList("SELECT state FROM website_audits WHERE website_id=? AND id=? AND mode='BROWSER'",String.class,websiteId,reportId);
        if(rows.isEmpty())throw new io.ramio.website.WebsiteProblemException(org.springframework.http.HttpStatus.NOT_FOUND,"AUDIT_NOT_FOUND","The browser scan does not exist for this website.");
        jdbc.update("UPDATE website_audits SET state='CANCELLED' WHERE website_id=? AND id=? AND mode='BROWSER' AND state='RUNNING'",websiteId,reportId);
        return Map.of("id",reportId,"state",jdbc.queryForObject("SELECT state FROM website_audits WHERE website_id=? AND id=?",String.class,websiteId,reportId));
    }
    public Map<String,Object> latestBrowser(Long websiteId) { return latest(websiteId,true); }
    private Map<String,Object> latest(Long websiteId,boolean browserMode) {
        websites.get(websiteId);
        var rows=jdbc.query("SELECT id,state,started_at,report,url,progress,scenario_request FROM website_audits WHERE website_id=? AND mode=? ORDER BY id DESC LIMIT 1",(rs,row)->{
            var value=new java.util.LinkedHashMap<String,Object>();
            value.put("id",rs.getLong("id"));value.put("state",rs.getString("state"));value.put("startedAt",rs.getTimestamp("started_at").toInstant());value.put("url",rs.getString("url"));
            value.put("scenarioRequest",rs.getString("scenario_request")==null?null:json.readTree(rs.getString("scenario_request")));
            String report=rs.getString("report");value.put("report",report==null?null:AuditAssessment.present(json.readTree(report)));String progress=rs.getString("progress");value.put("progress",progress==null?null:json.readTree(progress));return (Map<String,Object>)value;
        },websiteId,browserMode?"BROWSER":"STATIC");
        return rows.isEmpty()?Map.of("state","NOT_STARTED"):rows.getFirst();
    }
    @PreDestroy void close() { worker.shutdownNow(); }
}
