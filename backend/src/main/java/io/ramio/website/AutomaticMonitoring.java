package io.ramio.website;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** A small sequential sweep: at most ten bounded HTTP requests, never browser audits. */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "ramio.scheduler.enabled", havingValue = "true", matchIfMissing = true)
public class AutomaticMonitoring {
    private static final Logger log = LoggerFactory.getLogger(AutomaticMonitoring.class);
    private final JdbcTemplate jdbc;
    private final WebsiteMonitoringService monitoring;

    public AutomaticMonitoring(JdbcTemplate jdbc, WebsiteMonitoringService monitoring) {
        this.jdbc = jdbc;
        this.monitoring = monitoring;
    }

    // A short sweep discovers due sites. The database claim enforces the five-minute
    // per-site interval across restarts and multiple application instances.
    @Scheduled(initialDelayString = "${ramio.scheduler.startup-delay:PT5M}", fixedDelayString = "${ramio.scheduler.sweep-delay:PT15S}")
    public void sweep() {
        List<Long> ids;
        try {
            ids = jdbc.queryForList("SELECT id FROM websites WHERE NOT paused ORDER BY id LIMIT 10", Long.class);
        } catch (RuntimeException error) {
            log.warn("Automatic monitoring postponed: {}", error.getClass().getSimpleName());
            return;
        }
        for (Long id : ids) {
            if (Thread.currentThread().isInterrupted()) return;
            try {
                monitoring.checkScheduled(id);
            } catch (RuntimeException error) {
                // One target or storage failure must not stop subsequent sites or later sweeps.
                log.warn("Automatic check postponed for website {}: {}", id, error.getClass().getSimpleName());
            }
        }
    }
}
