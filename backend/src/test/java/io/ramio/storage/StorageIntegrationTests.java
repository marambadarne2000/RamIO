package io.ramio.storage;

import io.ramio.check.CheckResult;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
class StorageIntegrationTests {
    @Autowired private WebsiteRepository websites;
    @Autowired private CheckResultRepository results;
    @Autowired private CheckStorageService storage;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private Flyway flyway;

    private final String url = "https://storage.fixture.test/" + UUID.randomUUID();

    @AfterEach
    void removeOnlyThisTestsWebsite() {
        websites.findByUrl(url).ifPresent(website -> websites.deleteById(website.getId()));
    }

    @Test
    void usesRealPostgresqlAndReapplyingFlywayDoesNotRecreateTables() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("ramio_test");
        assertThat(jdbc.queryForObject("select version()", String.class)).startsWith("PostgreSQL 17.");
        var appliedVersions = java.util.Arrays.stream(flyway.info().applied())
                .map(migration -> migration.getVersion().toString()).toList();
        assertThat(appliedVersions).contains("1", "11");
        assertThat(flyway.info().pending()).isEmpty();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM pg_indexes WHERE tablename='website_audits' AND indexname='website_audits_comparison_identity_idx'", Integer.class)).isEqualTo(1);
        long originalTable = jdbc.queryForObject("SELECT 'websites'::regclass::oid::bigint", Long.class);
        assertThat(flyway.migrate().migrationsExecuted).isZero();
        assertThat(java.util.Arrays.stream(flyway.info().applied())
                .map(migration -> migration.getVersion().toString()).toList()).isEqualTo(appliedVersions);
        assertThat(jdbc.queryForObject("SELECT 'websites'::regclass::oid::bigint", Long.class)).isEqualTo(originalTable);
    }

    @Test
    void storesSuccessfulResultAndUtcTimestamps() {
        Instant measuredAt = Instant.parse("2026-11-15T10:00:00.123456Z");
        long id = storage.store(success(measuredAt, 24), StoredCheckResult.Trigger.MANUAL);
        var saved = results.findById(id).orElseThrow();
        var website = websites.findByUrl(url).orElseThrow();
        assertThat(website.getName()).isEqualTo("storage.fixture.test");
        assertThat(website.isPaused()).isFalse();
        assertThat(website.getCreatedAt()).isNotNull();
        assertThat(saved.getWebsite().getId()).isEqualTo(website.getId());
        assertThat(saved.getCheckedAt()).isEqualTo(measuredAt);
        assertThat(saved.getStatus()).isEqualTo(CheckResult.Status.UP);
        assertThat(saved.getHttpStatus()).isEqualTo(200);
        assertThat(saved.getResponseTimeMs()).isEqualTo(24);
        assertThat(saved.getAttemptDurationMs()).isEqualTo(25);
        assertThat(saved.getErrorType()).isNull();
        assertThat(saved.getTrigger()).isEqualTo(StoredCheckResult.Trigger.MANUAL);
    }

    @Test
    void storesNetworkFailureWithoutFakeHttpFields() {
        var failure = new CheckResult(url, CheckResult.Status.DOWN, null, null, 5000,
                CheckResult.ErrorType.TIMEOUT, Instant.now().truncatedTo(ChronoUnit.MICROS));
        long id = storage.store(failure, StoredCheckResult.Trigger.SCHEDULED);
        var saved = results.findById(id).orElseThrow();
        assertThat(saved.getHttpStatus()).isNull();
        assertThat(saved.getResponseTimeMs()).isNull();
        assertThat(saved.getErrorType()).isEqualTo(CheckResult.ErrorType.TIMEOUT);
        assertThat(saved.getTrigger()).isEqualTo(StoredCheckResult.Trigger.SCHEDULED);
    }

    @Test
    void reusesAWebsiteAndReturnsBoundedDeterministicHistory() {
        Instant time = Instant.now().truncatedTo(ChronoUnit.MICROS);
        storage.store(success(time.minusSeconds(1), 10), StoredCheckResult.Trigger.MANUAL);
        long middle = storage.store(success(time, 20), StoredCheckResult.Trigger.MANUAL);
        long newest = storage.store(success(time, 30), StoredCheckResult.Trigger.MANUAL);
        var website = websites.findByUrl(url).orElseThrow();
        assertThat(results.countByWebsiteId(website.getId())).isEqualTo(3);
        assertThat(results.findByWebsiteIdOrderByCheckedAtDescIdDesc(website.getId(), PageRequest.of(0, 2)))
                .extracting(StoredCheckResult::getId).containsExactly(newest, middle);
    }

    @Test
    void concurrentChecksDoNotDuplicateTheWebsite() throws Exception {
        try (var executor = Executors.newFixedThreadPool(4)) {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<Long>>();
            for (int i = 0; i < 6; i++) {
                futures.add(executor.submit(() -> storage.store(success(Instant.now(), 15), StoredCheckResult.Trigger.MANUAL)));
            }
            for (var future : futures) assertThat(future.get(10, TimeUnit.SECONDS)).isPositive();
        }
        var website = websites.findByUrl(url).orElseThrow();
        assertThat(results.countByWebsiteId(website.getId())).isEqualTo(6);
        assertThat(jdbc.queryForObject("select count(*) from websites where url = ?", Long.class, url)).isEqualTo(1);
    }

    @Test
    void uniqueUrlConstraintRejectsDuplicates() {
        websites.saveAndFlush(new Website("First", url));
        assertThatThrownBy(() -> websites.saveAndFlush(new Website("Duplicate", url)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void invalidMeasurementRollsBackWebsiteAndResultTogether() {
        var invalid = new CheckResult(url, CheckResult.Status.UP, 200, -1L, 10, null, Instant.now());
        assertThatThrownBy(() -> storage.store(invalid, StoredCheckResult.Trigger.MANUAL))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(websites.findByUrl(url)).isEmpty();
    }

    @Test
    void websiteDeletionCascadesToItsHistory() {
        long id = storage.store(success(Instant.now(), 15), StoredCheckResult.Trigger.MANUAL);
        var website = websites.findByUrl(url).orElseThrow();
        websites.deleteById(website.getId());
        assertThat(results.findById(id)).isEmpty();
    }

    @Test
    void foreignKeyRejectsResultsWithoutAWebsite() {
        assertThatThrownBy(() -> jdbc.update("""
                insert into check_results (website_id, checked_at, status, http_status,
                    response_time_ms, attempt_duration_ms, trigger_source)
                values (?, current_timestamp, 'UP', 200, 1, 1, 'MANUAL')
                """, Long.MAX_VALUE)).isInstanceOf(DataIntegrityViolationException.class);
    }

    private CheckResult success(Instant time, long millis) {
        return new CheckResult(url, CheckResult.Status.UP, 200, millis, millis + 1, null, time);
    }
}
