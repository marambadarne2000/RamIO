package io.ramio.website;

import io.ramio.check.CheckResult;
import io.ramio.check.WebsiteCheckService;
import io.ramio.storage.Website;
import io.ramio.storage.WebsiteRepository;
import java.time.Instant;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Runs the real Spring timer against isolated PostgreSQL with no external HTTP. */
@SpringBootTest(properties = {"ramio.scheduler.enabled=true", "ramio.scheduler.startup-delay=PT0.1S", "ramio.scheduler.sweep-delay=PT0.1S"})
@ActiveProfiles("test")
@org.springframework.test.annotation.DirtiesContext(classMode = org.springframework.test.annotation.DirtiesContext.ClassMode.AFTER_CLASS)
class MonitoringLifecycleTests {
    @Autowired WebsiteRepository websites;
    @Autowired JdbcTemplate jdbc;
    @Autowired MonitoringStatusController status;
    @MockitoBean WebsiteCheckService monitor;

    @Test void springTimerRunsAndPersistsScheduledResultWithoutManualInvocation() throws Exception {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("ramio_test");
        var latch = new CountDownLatch(1);
        String url = "https://example.com/timer-" + java.util.UUID.randomUUID();
        when(monitor.check(url)).thenAnswer(call -> {
            latch.countDown();
            return new CheckResult(url, CheckResult.Status.UP, 200, 8L, 9, null, Instant.now());
        });
        var website = websites.saveAndFlush(new Website("Timer fixture", url));
        try {
            assertThat(status.status().enabled()).isTrue();
            assertThat(status.status().intervalSeconds()).isEqualTo(300);
            assertThat(latch.await(5, TimeUnit.SECONDS)).isTrue();
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            long count;
            do {
                count = jdbc.queryForObject("select count(*) from check_results where website_id = ? AND trigger_source = 'SCHEDULED'", Long.class, website.getId());
                if (count > 0) break;
                Thread.sleep(20);
            } while (System.nanoTime() < until);
            assertThat(count).isEqualTo(1);
        } finally { websites.deleteById(website.getId()); }
    }
}
