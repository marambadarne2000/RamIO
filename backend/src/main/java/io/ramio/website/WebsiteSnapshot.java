package io.ramio.website;

import io.ramio.storage.Website;

public record WebsiteSnapshot(Long id, String url, long targetRevision) {
    public static WebsiteSnapshot from(Website website) {
        return new WebsiteSnapshot(website.getId(), website.getUrl(), website.getTargetRevision());
    }
}
