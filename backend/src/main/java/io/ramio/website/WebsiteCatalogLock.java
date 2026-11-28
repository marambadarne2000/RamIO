package io.ramio.website;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Component
public class WebsiteCatalogLock {
    private final JdbcTemplate jdbc;
    public WebsiteCatalogLock(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public void acquire() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Catalog mutations require a transaction");
        }
        // Shared by every catalog mutation and automatic registration, across app instances.
        jdbc.query("SELECT pg_advisory_xact_lock(353282804047)", rows -> (Object) null);
    }
}
