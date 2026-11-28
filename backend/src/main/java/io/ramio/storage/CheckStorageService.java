package io.ramio.storage;

import io.ramio.check.CheckResult;
import java.net.URI;
import java.util.Optional;
import io.ramio.website.WebsiteCatalogLock;
import io.ramio.website.WebsiteManagementService;
import io.ramio.website.WebsiteProblemException;
import io.ramio.website.WebsiteSnapshot;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CheckStorageService {
    private final WebsiteRepository websites;
    private final CheckResultRepository results;
    private final WebsiteCatalogLock lock;
    private final io.ramio.website.MonitoringClaims claims;

    public CheckStorageService(WebsiteRepository websites, CheckResultRepository results, WebsiteCatalogLock lock, io.ramio.website.MonitoringClaims claims) {
        this.websites = websites;
        this.results = results;
        this.lock = lock;
        this.claims = claims;
    }

    @Transactional(readOnly = true, timeout = 5)
    public Optional<WebsiteSnapshot> findForCheck(String url) {
        return websites.findByUrl(url).map(WebsiteSnapshot::from);
    }

    @Transactional(timeout = 5)
    public Long store(CheckResult result, StoredCheckResult.Trigger trigger) {
        lock.acquire();
        String host = URI.create(result.url()).getHost();
        String defaultName = host.substring(0, Math.min(120, host.length()));
        Website website = websites.findByUrl(result.url()).orElseGet(() -> {
            WebsiteManagementService.requireCapacity(websites.count());
            return websites.saveAndFlush(new Website(defaultName, result.url()));
        });
        return results.saveAndFlush(new StoredCheckResult(website, result, trigger)).getId();
    }

    @Transactional(timeout = 5)
    public Long storeForWebsite(WebsiteSnapshot snapshot, CheckResult result, StoredCheckResult.Trigger trigger) {
        return storeClaimed(snapshot, result, trigger, null);
    }

    @Transactional(timeout = 5)
    public Long storeClaimed(WebsiteSnapshot snapshot, CheckResult result, StoredCheckResult.Trigger trigger, java.util.UUID owner) {
        lock.acquire();
        if (owner != null) claims.requireOwned(snapshot.id(), owner);
        Website website = websites.findById(snapshot.id()).orElseThrow(CheckStorageService::changed);
        if (!website.getUrl().equals(snapshot.url()) || website.getTargetRevision() != snapshot.targetRevision()
                || !result.url().equals(snapshot.url())) throw changed();
        if (trigger == StoredCheckResult.Trigger.SCHEDULED && website.isPaused())
            throw WebsiteProblemException.conflict("WEBSITE_PAUSED", "The website was paused during the automatic check.");
        return results.saveAndFlush(new StoredCheckResult(website, result, trigger)).getId();
    }

    private static WebsiteProblemException changed() {
        return WebsiteProblemException.conflict("WEBSITE_CHANGED",
                "The website changed or was removed while the check was running. Run the check again.");
    }
}
