package io.ramio.website;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Cross-instance exclusion with crash recovery; no connection is held during HTTP. */
@Service
public class MonitoringClaims {
    private final JdbcTemplate jdbc;
    private final WebsiteCatalogLock catalog;

    public MonitoringClaims(JdbcTemplate jdbc, WebsiteCatalogLock catalog) {
        this.jdbc = jdbc;
        this.catalog = catalog;
    }

    @Transactional(timeout = 5)
    public UUID acquire(Long id, boolean scheduled) {
        catalog.acquire();
        UUID owner = UUID.randomUUID();
        // Manual checks also defer the next automatic check. Time is database time,
        // so two application instances need not have perfectly synchronized clocks.
        int changed = jdbc.update("""
            INSERT INTO monitoring_claims (website_id, owner, expires_at)
            SELECT id, ?, CURRENT_TIMESTAMP + INTERVAL '2 minutes' FROM websites w
            WHERE id = ? AND (? = FALSE OR (NOT paused AND NOT EXISTS (
                SELECT 1 FROM check_results r WHERE r.website_id = w.id
                AND r.checked_at > CURRENT_TIMESTAMP - INTERVAL '5 minutes')))
            ON CONFLICT (website_id) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at
            WHERE monitoring_claims.expires_at <= CURRENT_TIMESTAMP
            """, owner, id, scheduled);
        return changed == 1 ? owner : null;
    }

    public void release(Long id, UUID owner) {
        jdbc.update("DELETE FROM monitoring_claims WHERE website_id = ? AND owner = ?", id, owner);
    }

    /** Called inside the catalog/storage transaction: an expired worker cannot save. */
    public void requireOwned(Long id, UUID owner) {
        var owned = jdbc.queryForList("SELECT owner FROM monitoring_claims WHERE website_id = ? AND owner = ? AND expires_at > CURRENT_TIMESTAMP FOR UPDATE", UUID.class, id, owner);
        if (owned.isEmpty()) throw WebsiteProblemException.conflict("WEBSITE_CHANGED", "The monitoring claim expired. Run the check again.");
    }
}
