package io.ramio.analytics;

import io.ramio.check.CheckResult;
import io.ramio.storage.StoredCheckResult;
import io.ramio.website.WebsiteManagementService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true, timeout = 5, isolation = Isolation.REPEATABLE_READ)
public class AnalyticsService {
    private static final String AGGREGATES = """
            count(*) AS total,
            count(*) FILTER (WHERE status = 'UP') AS successful,
            count(*) FILTER (WHERE status = 'REDIRECT') AS redirects,
            count(*) FILTER (WHERE status = 'DOWN') AS failed,
            count(*) FILTER (WHERE error_type IS NOT NULL) AS network_failures,
            count(response_time_ms) AS response_samples,
            avg(response_time_ms) AS average_ms
            """;
    private final NamedParameterJdbcTemplate jdbc;
    private final WebsiteManagementService websites;
    private final Clock clock;

    public AnalyticsService(NamedParameterJdbcTemplate jdbc, WebsiteManagementService websites, Clock clock) {
        this.jdbc = jdbc;
        this.websites = websites;
        this.clock = clock;
    }

    public CheckHistoryView history(Long id, String from, String to, String limitValue, String offsetValue) {
        websites.get(id); // A missing website is not an empty history.
        TimeWindow window = TimeWindow.parse(from, to, clock.instant());
        int limit = TimeWindow.integer(limitValue, 100, 1, 100, "limit");
        int offset = TimeWindow.integer(offsetValue, 0, 0, 10000, "offset");
        var parameters = parameters(window, id).addValue("limit", limit).addValue("offset", offset);
        CheckStatistics stats = statistics(window, id);
        List<StoredCheckView> items = jdbc.query("SELECT * FROM check_results" + where(id)
                + " ORDER BY checked_at DESC, id DESC LIMIT :limit OFFSET :offset", parameters,
                (row, number) -> check(row));
        return new CheckHistoryView(id, window, limit, offset, stats.totalChecks(),
                (long) offset + items.size() < stats.totalChecks(), stats, series(window, id), items);
    }

    public DashboardView dashboard(String from, String to) {
        Instant generatedAt = clock.instant();
        TimeWindow window = TimeWindow.parse(from, to, generatedAt);
        var all = websites.list();
        long paused = all.stream().filter(site -> site.paused()).count();
        var counts = new DashboardView.WebsiteCounts(all.size(), all.size() - paused, paused,
                all.stream().filter(site -> site.status().equals("UP")).count(),
                all.stream().filter(site -> site.status().equals("REDIRECT")).count(),
                all.stream().filter(site -> site.status().equals("DOWN")).count(),
                all.stream().filter(site -> site.status().equals("NOT_CHECKED")).count(),
                all.stream().filter(site -> !site.paused() && site.stale()).count());
        return new DashboardView(generatedAt, window, counts, statistics(window, null), series(window, null), all);
    }

    private CheckStatistics statistics(TimeWindow window, Long id) {
        return jdbc.queryForObject("SELECT " + AGGREGATES
                        + ", min(checked_at) AS first_at, max(checked_at) AS last_at FROM check_results" + where(id),
                parameters(window, id), (row, number) -> {
                    long total = row.getLong("total");
                    long successful = row.getLong("successful");
                    BigDecimal rate = total == 0 ? null : BigDecimal.valueOf(successful).multiply(BigDecimal.valueOf(100))
                            .divide(BigDecimal.valueOf(total), 2, RoundingMode.HALF_UP);
                    return new CheckStatistics(total, successful, row.getLong("redirects"), row.getLong("failed"),
                            row.getLong("network_failures"), row.getLong("response_samples"), rate,
                            rounded(row.getBigDecimal("average_ms")), timestamp(row, "first_at"), timestamp(row, "last_at"));
                });
    }

    private List<TimeBucket> series(TimeWindow window, Long id) {
        String bucket = "floor(extract(epoch FROM (checked_at - CAST(:from AS timestamptz))) / :bucketSeconds)::integer";
        Map<Integer, BucketData> data = new HashMap<>();
        jdbc.query("SELECT " + bucket + " AS bucket, " + AGGREGATES + " FROM check_results" + where(id)
                        + " GROUP BY bucket ORDER BY bucket", parameters(window, id), row -> {
                    data.put(row.getInt("bucket"), new BucketData(row.getLong("total"), row.getLong("successful"),
                            row.getLong("redirects"), row.getLong("failed"), row.getLong("network_failures"),
                            row.getLong("response_samples"), rounded(row.getBigDecimal("average_ms"))));
                });
        long bucketNanos = Duration.ofSeconds(window.bucketSeconds()).toNanos();
        int count = (int) ((Duration.between(window.from(), window.to()).toNanos() + bucketNanos - 1) / bucketNanos);
        var series = new ArrayList<TimeBucket>(count);
        for (int index = 0; index < count; index++) {
            Instant start = window.from().plusSeconds((long) index * window.bucketSeconds());
            Instant end = start.plusSeconds(window.bucketSeconds());
            if (end.isAfter(window.to())) end = window.to();
            BucketData values = data.getOrDefault(index, new BucketData(0, 0, 0, 0, 0, 0, null));
            series.add(new TimeBucket(start, end, values.total(), values.successful(), values.redirects(), values.failed(),
                    values.networkFailures(), values.samples(), values.average()));
        }
        return List.copyOf(series);
    }

    private String where(Long id) {
        return " WHERE checked_at >= :from AND checked_at < :to" + (id == null ? "" : " AND website_id = :websiteId");
    }

    private MapSqlParameterSource parameters(TimeWindow window, Long id) {
        var parameters = new MapSqlParameterSource()
                .addValue("from", window.from().atOffset(ZoneOffset.UTC))
                .addValue("to", window.to().atOffset(ZoneOffset.UTC))
                .addValue("bucketSeconds", window.bucketSeconds());
        if (id != null) parameters.addValue("websiteId", id);
        return parameters;
    }

    private StoredCheckView check(ResultSet row) throws SQLException {
        String error = row.getString("error_type");
        return new StoredCheckView(row.getLong("id"), timestamp(row, "checked_at"),
                CheckResult.Status.valueOf(row.getString("status")), row.getObject("http_status", Integer.class),
                row.getObject("response_time_ms", Long.class), row.getLong("attempt_duration_ms"),
                error == null ? null : CheckResult.ErrorType.valueOf(error),
                StoredCheckResult.Trigger.valueOf(row.getString("trigger_source")));
    }

    private Instant timestamp(ResultSet row, String column) throws SQLException {
        var value = row.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }

    private BigDecimal rounded(BigDecimal value) { return value == null ? null : value.setScale(2, RoundingMode.HALF_UP); }

    private record BucketData(long total, long successful, long redirects, long failed, long networkFailures,
                               long samples, BigDecimal average) {}
}
