package io.ramio.analytics;

import io.ramio.website.WebsiteView;
import java.time.Instant;
import java.util.List;

public record DashboardView(Instant generatedAt, TimeWindow window, WebsiteCounts websites, CheckStatistics checks,
                             List<TimeBucket> responseTimeSeries, List<WebsiteView> monitoredWebsites) {
    public record WebsiteCounts(long total, long active, long paused, long latestUp, long latestRedirect,
                                 long latestDown, long notChecked, long activeStale) {}
}
