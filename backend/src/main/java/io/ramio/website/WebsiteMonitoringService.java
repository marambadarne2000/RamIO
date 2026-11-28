package io.ramio.website;

import io.ramio.check.CheckResult;
import io.ramio.check.WebsiteCheckService;
import io.ramio.storage.CheckStorageService;
import io.ramio.storage.StoredCheckResult;
import org.springframework.stereotype.Service;

@Service
public class WebsiteMonitoringService {
    private final WebsiteManagementService websites;
    private final WebsiteCheckService monitor;
    private final CheckStorageService storage;
    private final MonitoringClaims claims;

    public WebsiteMonitoringService(WebsiteManagementService websites, WebsiteCheckService monitor, CheckStorageService storage, MonitoringClaims claims) {
        this.websites = websites;
        this.monitor = monitor;
        this.storage = storage;
        this.claims = claims;
    }

    public CheckResult check(Long id) {
        return execute(id, false);
    }

    public CheckResult checkScheduled(Long id) {
        return execute(id, true);
    }

    private CheckResult execute(Long id, boolean scheduled) {
        WebsiteSnapshot snapshot = websites.snapshot(id);
        var owner = claims.acquire(id, scheduled);
        if (owner == null) {
            if (scheduled) return null;
            throw new io.ramio.check.MonitoringBusyException();
        }
        try {
        // A deliberate manual check remains available on a paused website.
        CheckResult result = monitor.check(snapshot.url());
        storage.storeClaimed(snapshot, result, scheduled ? StoredCheckResult.Trigger.SCHEDULED : StoredCheckResult.Trigger.MANUAL, owner);
        return result;
        } finally {
            claims.release(id, owner);
        }
    }
}
