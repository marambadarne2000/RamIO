package io.ramio.website;

import io.ramio.storage.Website;
import java.time.Instant;
import java.time.Duration;
import io.ramio.analytics.StoredCheckView;
import io.ramio.storage.StoredCheckResult;

public record WebsiteView(Long id, String name, String url, boolean paused, Instant createdAt, Instant updatedAt,
                           String status, boolean stale, StoredCheckView lastCheck) {
    public static WebsiteView from(Website website) {
        return new WebsiteView(website.getId(), website.getName(), website.getUrl(), website.isPaused(),
                website.getCreatedAt(), website.getUpdatedAt(), "NOT_CHECKED", false, null);
    }

    public static WebsiteView from(Website website, StoredCheckResult latest, Instant now) {
        if (latest == null) return from(website);
        boolean stale = !latest.getCheckedAt().isAfter(now.minus(Duration.ofMinutes(10)));
        return new WebsiteView(website.getId(), website.getName(), website.getUrl(), website.isPaused(),
                website.getCreatedAt(), website.getUpdatedAt(), latest.getStatus().name(), stale, StoredCheckView.from(latest));
    }
}
