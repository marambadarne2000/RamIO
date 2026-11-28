package io.ramio.website;

import io.ramio.check.CheckResult;
import io.ramio.check.MonitoringBusyException;
import io.ramio.check.WebsiteCheckService;
import io.ramio.storage.CheckStorageService;
import io.ramio.storage.StoredCheckResult;
import io.ramio.storage.Website;
import io.ramio.storage.WebsiteRepository;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@SpringBootTest
@ActiveProfiles("test")
class AutomaticMonitoringTests {
    @Autowired WebsiteRepository websites;
    @Autowired WebsiteManagementService management;
    @Autowired WebsiteMonitoringService monitoring;
    @Autowired MonitoringClaims claims;
    @Autowired CheckStorageService storage;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean WebsiteCheckService monitor;

    @BeforeEach void setup() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("ramio_test");
        websites.deleteAll();
        when(monitor.check(anyString())).thenAnswer(call -> success(call.getArgument(0)));
    }
    @AfterEach void cleanup() { websites.deleteAll(); }
    Website site(String path) { return websites.saveAndFlush(new Website("Fixture", "https://example.com/" + path)); }
    CheckResult success(String url) { return new CheckResult(url, CheckResult.Status.UP, 200, 12L, 13, null, Instant.now()); }
    long count(Long id) { return jdbc.queryForObject("select count(*) from check_results where website_id = ?", Long.class, id); }
    void pause(Long id) { jdbc.update("update websites set paused = true where id = ?", id); }

    @Test void dueSiteIsStoredAsScheduledAndNotRepeatedByAnotherSweep() {
        var site = site("due");
        var scheduler = new AutomaticMonitoring(jdbc, monitoring);
        scheduler.sweep(); scheduler.sweep();
        assertThat(count(site.getId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("select trigger_source from check_results where website_id = ?", String.class, site.getId())).isEqualTo("SCHEDULED");
        verify(monitor, times(1)).check(site.getUrl());
    }
    @Test void pausedSiteIsNotProbedButManualCheckRemainsAvailable() {
        var site = site("paused"); pause(site.getId());
        new AutomaticMonitoring(jdbc, monitoring).sweep();
        verifyNoInteractions(monitor);
        monitoring.check(site.getId());
        assertThat(count(site.getId())).isEqualTo(1);
    }
    @Test void recentManualCheckDefersScheduledCheckAndOldCheckBecomesDue() {
        var site = site("recent");
        monitoring.check(site.getId());
        assertThat(monitoring.checkScheduled(site.getId())).isNull();
        jdbc.update("update check_results set checked_at = CURRENT_TIMESTAMP - INTERVAL '6 minutes' where website_id = ?", site.getId());
        assertThat(monitoring.checkScheduled(site.getId())).isNotNull();
        assertThat(count(site.getId())).isEqualTo(2);
    }
    @Test void claimsExcludeOtherInstancesAndOnlyOwnerCanRelease() {
        var site = site("claims");
        UUID owner = claims.acquire(site.getId(), false);
        assertThat(owner).isNotNull();
        var secondInstance = new MonitoringClaims(jdbc, new WebsiteCatalogLock(jdbc));
        // Use the proxied service for transaction boundaries; shared rows are the authority.
        assertThat(claims.acquire(site.getId(), false)).isNull();
        secondInstance.release(site.getId(), UUID.randomUUID());
        assertThat(claims.acquire(site.getId(), false)).isNull();
        claims.release(site.getId(), owner);
        assertThat(claims.acquire(site.getId(), false)).isNotNull();
    }
    @Test void expiredClaimCanBeRecoveredAndOldOwnerCannotSaveOrReleaseNewClaim() {
        var site = site("expired");
        var snapshot = management.snapshot(site.getId());
        UUID old = claims.acquire(site.getId(), false);
        jdbc.update("update monitoring_claims set expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second' where website_id = ?", site.getId());
        UUID fresh = claims.acquire(site.getId(), false);
        assertThat(fresh).isNotNull().isNotEqualTo(old);
        assertThatThrownBy(() -> storage.storeClaimed(snapshot, success(site.getUrl()), StoredCheckResult.Trigger.SCHEDULED, old)).isInstanceOf(WebsiteProblemException.class);
        claims.release(site.getId(), old);
        assertThat(claims.acquire(site.getId(), false)).isNull();
        assertThat(count(site.getId())).isZero();
    }
    @Test void pauseDuringHttpDiscardsScheduledResultAndReleasesClaim() {
        var site = site("pause-race");
        when(monitor.check(site.getUrl())).thenAnswer(call -> { pause(site.getId()); return success(site.getUrl()); });
        assertThatThrownBy(() -> monitoring.checkScheduled(site.getId())).isInstanceOf(WebsiteProblemException.class);
        assertThat(count(site.getId())).isZero();
        assertThat(claims.acquire(site.getId(), false)).isNotNull();
    }
    @Test void deletionDuringHttpCannotRecreateWebsiteOrResult() {
        var site = site("delete-race");
        when(monitor.check(site.getUrl())).thenAnswer(call -> { websites.deleteById(site.getId()); return success(site.getUrl()); });
        assertThatThrownBy(() -> monitoring.checkScheduled(site.getId())).isInstanceOf(WebsiteProblemException.class);
        assertThat(websites.existsById(site.getId())).isFalse();
        assertThat(count(site.getId())).isZero();
    }
    @Test void changedUrlDuringHttpCannotPolluteNewTargetHistory() {
        var site = site("url-race");
        when(monitor.check(site.getUrl())).thenAnswer(call -> {
            jdbc.update("update websites set url = ?, target_revision = target_revision + 1 where id = ?", "https://example.com/new", site.getId());
            return success(site.getUrl());
        });
        assertThatThrownBy(() -> monitoring.checkScheduled(site.getId())).isInstanceOf(WebsiteProblemException.class);
        assertThat(count(site.getId())).isZero();
    }
    @Test void oneTargetFailureDoesNotStopOtherSitesAndFailedClaimIsReleased() {
        var first = site("broken"); var second = site("healthy");
        when(monitor.check(first.getUrl())).thenThrow(new MonitoringBusyException());
        new AutomaticMonitoring(jdbc, monitoring).sweep();
        assertThat(count(first.getId())).isZero();
        assertThat(count(second.getId())).isEqualTo(1);
        assertThat(claims.acquire(first.getId(), false)).isNotNull();
    }
    @Test void networkFailureIsSavedTruthfullyAndRespectsInterval() {
        var site = site("timeout");
        when(monitor.check(site.getUrl())).thenReturn(new CheckResult(site.getUrl(), CheckResult.Status.DOWN, null, null, 5000, CheckResult.ErrorType.TIMEOUT, Instant.now()));
        monitoring.checkScheduled(site.getId());
        assertThat(monitoring.checkScheduled(site.getId())).isNull();
        assertThat(jdbc.queryForObject("select error_type from check_results where website_id = ?", String.class, site.getId())).isEqualTo("TIMEOUT");
    }
    @Test void manualAndScheduledChecksCannotOverlapOnSameWebsite() throws Exception {
        var site = site("overlap");
        var entered = new CountDownLatch(1); var finish = new CountDownLatch(1);
        when(monitor.check(site.getUrl())).thenAnswer(call -> {
            entered.countDown(); assertThat(finish.await(10, TimeUnit.SECONDS)).isTrue(); return success(site.getUrl());
        });
        try (var executor = Executors.newSingleThreadExecutor()) {
            var job = executor.submit(() -> monitoring.checkScheduled(site.getId()));
            try {
                assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> monitoring.check(site.getId())).isInstanceOf(MonitoringBusyException.class);
                assertThat(monitoring.checkScheduled(site.getId())).isNull();
            } finally { finish.countDown(); }
            assertThat(job.get(10, TimeUnit.SECONDS)).isNotNull();
        }
        assertThat(count(site.getId())).isEqualTo(1);
    }
    @Test void databaseFailurePostponesSweepInsteadOfKillingScheduler() {
        JdbcTemplate unavailable = mock(JdbcTemplate.class);
        when(unavailable.queryForList(anyString(), eq(Long.class))).thenThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture"));
        assertThatCode(() -> new AutomaticMonitoring(unavailable, monitoring).sweep()).doesNotThrowAnyException();
        verifyNoInteractions(monitor);
    }
}
