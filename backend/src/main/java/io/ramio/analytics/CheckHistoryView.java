package io.ramio.analytics;

import java.util.List;

public record CheckHistoryView(Long websiteId, TimeWindow window, int limit, int offset, long total,
                                boolean hasMore, CheckStatistics summary, List<TimeBucket> responseTimeSeries,
                                List<StoredCheckView> items) {}
