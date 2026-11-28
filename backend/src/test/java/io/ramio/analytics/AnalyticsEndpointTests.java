package io.ramio.analytics;

import io.ramio.check.CheckResult;
import io.ramio.storage.CheckResultRepository;
import io.ramio.storage.StoredCheckResult;
import io.ramio.storage.Website;
import io.ramio.storage.WebsiteRepository;
import io.ramio.website.WebsiteManagementService;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class AnalyticsEndpointTests {
    private static final Instant NOW = Instant.parse("2026-11-16T12:00:00Z");
    private static final HttpClient client = HttpClient.newHttpClient();
    @LocalServerPort private int port;
    @Autowired private WebsiteRepository websites;
    @Autowired private CheckResultRepository results;
    @Autowired private WebsiteManagementService management;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private Clock clock;
    private final JsonMapper json = JsonMapper.builder().build();

    @BeforeEach
    void cleanOnlyTestDatabaseAndFreezeTime() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("ramio_test");
        websites.deleteAll();
        when(clock.instant()).thenReturn(NOW);
        when(clock.getZone()).thenReturn(ZoneOffset.UTC);
    }
    @AfterEach void clean() { websites.deleteAll(); }
    @AfterAll static void closeClient() { client.close(); }

    @Test
    void emptyDashboardHasNullMetricsAndExplicitEmptyBuckets() throws Exception {
        JsonNode dashboard = get("/api/dashboard");
        assertThat(dashboard.get("websites").get("total").asLong()).isZero();
        assertThat(dashboard.get("checks").get("totalChecks").asLong()).isZero();
        assertThat(dashboard.get("checks").get("successRatePercent").isNull()).isTrue();
        assertThat(dashboard.get("checks").get("avgResponseTimeMs").isNull()).isTrue();
        assertThat(dashboard.get("responseTimeSeries").size()).isEqualTo(24);
        for (JsonNode bucket : dashboard.get("responseTimeSeries")) {
            assertThat(bucket.get("totalChecks").asLong()).isZero();
            assertThat(bucket.get("avgResponseTimeMs").isNull()).isTrue();
        }
        assertThat(dashboard.get("monitoredWebsites").isEmpty()).isTrue();
    }

    @Test
    void latestResultsDistinguishUnmeasuredFreshStaleAndPausedSites() throws Exception {
        Website unchecked = site("Unchecked", "unchecked");
        Website fresh = site("Fresh", "fresh");
        Website stale = site("Stale", "stale");
        Website paused = site("Paused", "paused");
        save(fresh, NOW.minusSeconds(60), 200, 20L, null);
        save(stale, NOW.minusSeconds(600), 503, 40L, null);
        save(paused, NOW.minusSeconds(3600), 200, 30L, null);
        management.patch(paused.getId(), new WebsiteManagementService.Patch(null, null, true, false));
        JsonNode never = get("/api/websites/" + unchecked.getId());
        assertThat(never.get("status").asString()).isEqualTo("NOT_CHECKED");
        assertThat(never.get("lastCheck").isNull()).isTrue();
        assertThat(never.get("stale").asBoolean()).isFalse();
        assertThat(get("/api/websites/" + fresh.getId()).get("stale").asBoolean()).isFalse();
        assertThat(get("/api/websites/" + stale.getId()).get("stale").asBoolean()).isTrue();
        JsonNode pausedView = get("/api/websites/" + paused.getId());
        assertThat(pausedView.get("paused").asBoolean()).isTrue();
        assertThat(pausedView.get("status").asString()).isEqualTo("UP");
        JsonNode counts = get("/api/dashboard").get("websites");
        assertThat(counts.get("total").asLong()).isEqualTo(4);
        assertThat(counts.get("active").asLong()).isEqualTo(3);
        assertThat(counts.get("paused").asLong()).isEqualTo(1);
        assertThat(counts.get("notChecked").asLong()).isEqualTo(1);
        assertThat(counts.get("activeStale").asLong()).isEqualTo(1);
    }

    @Test
    void latestAndHistoryUseIdToBreakEqualTimestampTies() throws Exception {
        Website website = site("Ties", "ties");
        save(website, NOW.minusSeconds(60), 200, 10L, null);
        long newest = save(website, NOW.minusSeconds(60), 503, 20L, null);
        JsonNode view = get("/api/websites/" + website.getId());
        assertThat(view.get("status").asString()).isEqualTo("DOWN");
        assertThat(view.get("lastCheck").get("id").asLong()).isEqualTo(newest);
        assertThat(get("/api/websites").get(0).get("lastCheck").get("id").asLong()).isEqualTo(newest);
        assertThat(get(history(website) + "?limit=1").get("items").get(0).get("id").asLong()).isEqualTo(newest);
    }

    @Test
    void dashboardUsesAllMeasurementsAndExcludesNullNetworkTimesFromAverage() throws Exception {
        Website alpha = site("Alpha", "alpha");
        Website beta = site("Beta", "beta");
        Website old = site("Old", "old");
        site("Never", "never");
        save(alpha, NOW.minusSeconds(7200), 200, 100L, null);
        save(alpha, NOW.minusSeconds(3600), 200, 300L, null);
        save(alpha, NOW.minusSeconds(3600), 302, 200L, null);
        save(alpha, NOW.minusSeconds(120), null, null, CheckResult.ErrorType.DNS);
        save(beta, NOW.minusSeconds(10800), 503, 50L, null);
        save(beta, NOW.minusSeconds(120), 200, 150L, null);
        save(old, NOW.minusSeconds(172800), 200, 500L, null);
        management.patch(beta.getId(), new WebsiteManagementService.Patch(null, null, true, false));
        JsonNode dashboard = get("/api/dashboard");
        JsonNode stats = dashboard.get("checks");
        assertThat(stats.get("totalChecks").asLong()).isEqualTo(6);
        assertThat(stats.get("successfulChecks").asLong()).isEqualTo(3);
        assertThat(stats.get("redirectChecks").asLong()).isEqualTo(1);
        assertThat(stats.get("failedChecks").asLong()).isEqualTo(2);
        assertThat(stats.get("networkFailures").asLong()).isEqualTo(1);
        assertThat(stats.get("responseTimeSamples").asLong()).isEqualTo(5);
        assertDecimal(stats.get("avgResponseTimeMs"), "160.00");
        assertDecimal(stats.get("successRatePercent"), "50.00");
        assertThat(dashboard.get("websites").get("latestUp").asLong()).isEqualTo(2);
        assertThat(dashboard.get("websites").get("latestDown").asLong()).isEqualTo(1);
    }

    @Test
    void historyIsPaginatedButSummaryAndSeriesCoverTheWholeSelectedWindow() throws Exception {
        Website website = site("History", "history");
        long first = save(website, NOW.minusSeconds(180), 200, 100L, null);
        long second = save(website, NOW.minusSeconds(120), 200, 200L, null);
        long third = save(website, NOW.minusSeconds(60), null, null, CheckResult.ErrorType.TIMEOUT);
        Website other = site("Other", "other");
        save(other, NOW.minusSeconds(30), 200, 999L, null);
        JsonNode page = get(history(website) + "?limit=1&offset=1");
        assertThat(page.get("total").asLong()).isEqualTo(3);
        assertThat(page.get("hasMore").asBoolean()).isTrue();
        assertThat(page.get("items").size()).isEqualTo(1);
        assertThat(page.get("items").get(0).get("id").asLong()).isEqualTo(second);
        assertThat(page.get("summary").get("totalChecks").asLong()).isEqualTo(3);
        assertDecimal(page.get("summary").get("successRatePercent"), "66.67");
        assertDecimal(page.get("summary").get("avgResponseTimeMs"), "150.00");
        JsonNode lastPage = get(history(website) + "?limit=2&offset=2");
        assertThat(lastPage.get("hasMore").asBoolean()).isFalse();
        assertThat(lastPage.get("items").get(0).get("id").asLong()).isEqualTo(first);
        JsonNode newest = get(history(website) + "?limit=1").get("items").get(0);
        assertThat(newest.get("id").asLong()).isEqualTo(third);
        assertThat(newest.get("responseTimeMs").isNull()).isTrue();
        assertThat(newest.get("httpStatus").isNull()).isTrue();
        assertThat(get(history(website) + "?offset=10000").get("items").isEmpty()).isTrue();
    }

    @Test
    void timeRangeIncludesFromAndExcludesToAtMicrosecondPrecision() throws Exception {
        Website website = site("Bounds", "bounds");
        Instant from = NOW.minusSeconds(3600);
        save(website, from.minusNanos(1000), 200, 999L, null);
        long included = save(website, from, 200, 10L, null);
        save(website, NOW, 200, 999L, null);
        JsonNode page = get(history(website) + "?from=" + from + "&to=" + NOW);
        assertThat(page.get("total").asLong()).isEqualTo(1);
        assertThat(page.get("items").get(0).get("id").asLong()).isEqualTo(included);
        assertDecimal(page.get("summary").get("avgResponseTimeMs"), "10.00");
    }

    @Test
    void bucketsContainGapsAndOverallMeanIsWeightedBySamples() throws Exception {
        Website website = site("Buckets", "buckets");
        Instant from = NOW.minusSeconds(10800);
        save(website, from.plusSeconds(900), 200, 100L, null);
        save(website, from.plusSeconds(2700), 200, 200L, null);
        save(website, from.plusSeconds(9000), 200, 600L, null);
        JsonNode dashboard = get("/api/dashboard?from=" + from + "&to=" + NOW);
        var series = dashboard.get("responseTimeSeries");
        assertThat(series.size()).isEqualTo(3);
        assertDecimal(series.get(0).get("avgResponseTimeMs"), "150.00");
        assertThat(series.get(1).get("totalChecks").asLong()).isZero();
        assertThat(series.get(1).get("avgResponseTimeMs").isNull()).isTrue();
        assertDecimal(series.get(2).get("avgResponseTimeMs"), "600.00");
        assertDecimal(dashboard.get("checks").get("avgResponseTimeMs"), "300.00");
    }

    @Test
    void longRangesUseDailyBucketsAndPartialFinalBucketEndsAtTheRequestedTo() throws Exception {
        String from = NOW.minusSeconds(2 * 86400L + 3600).toString();
        JsonNode dashboard = get("/api/dashboard?from=" + from + "&to=" + NOW);
        assertThat(dashboard.get("window").get("bucketSeconds").asInt()).isEqualTo(86400);
        var series = dashboard.get("responseTimeSeries");
        assertThat(series.size()).isEqualTo(3);
        assertThat(series.get(2).get("to").asString()).isEqualTo(NOW.toString());
    }

    @Test
    void realZeroMillisecondMeasurementRemainsDistinctFromNoSamples() throws Exception {
        Website website = site("Zero", "zero");
        save(website, NOW.minusSeconds(60), 200, 0L, null);
        JsonNode stats = get(history(website)).get("summary");
        assertThat(stats.get("responseTimeSamples").asLong()).isEqualTo(1);
        assertDecimal(stats.get("avgResponseTimeMs"), "0.00");
        assertDecimal(stats.get("successRatePercent"), "100.00");
    }

    @Test
    void emptyHistoryAndMissingWebsiteAreDifferentAndUrlResetUpdatesLatest() throws Exception {
        Website website = site("Empty", "empty");
        assertThat(get(history(website)).get("total").asLong()).isZero();
        save(website, NOW.minusSeconds(60), 200, 50L, null);
        management.patch(website.getId(), new WebsiteManagementService.Patch(null, "https://example.com/new-target", null, true));
        assertThat(get("/api/websites/" + website.getId()).get("status").asString()).isEqualTo("NOT_CHECKED");
        assertThat(get(history(website)).get("total").asLong()).isZero();
        assertThat(response("/api/websites/" + Long.MAX_VALUE + "/checks").statusCode()).isEqualTo(404);
        assertThat(response("/api/websites/0/checks").statusCode()).isEqualTo(400);
    }

    @ParameterizedTest
    @ValueSource(strings = {"limit=0", "limit=101", "limit=bad", "limit=", "offset=-1", "offset=10001", "offset=1.5",
            "from=bad", "to=bad", "from=2026-11-16T12:00:00Z", "from=2026-10-01T00:00:00Z",
            "from=2026-11-16T10:00:00Z&to=2026-11-16T09:00:00Z"})
    void invalidHistoryQueriesReturnProblemDetails(String query) throws Exception {
        Website website = site("Invalid", "invalid");
        var response = response(history(website) + "?" + query);
        assertThat(response.statusCode()).withFailMessage(response.body()).isEqualTo(400);
        assertThat(response.headers().firstValue("content-type").orElse("")).startsWith("application/problem+json");
        assertThat(json.readTree(response.body()).get("code").asString()).isEqualTo("INVALID_ANALYTICS_REQUEST");
    }

    @Test
    void invalidDashboardRangeReturnsProblemDetails() throws Exception {
        var response = response("/api/dashboard?from=invalid");
        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(json.readTree(response.body()).get("code").asString()).isEqualTo("INVALID_ANALYTICS_REQUEST");
    }

    private Website site(String name, String path) { return websites.saveAndFlush(new Website(name, "https://example.com/analytics/" + path)); }

    private long save(Website website, Instant time, Integer code, Long millis, CheckResult.ErrorType error) {
        var status = code == null ? CheckResult.Status.DOWN : code >= 200 && code < 300 ? CheckResult.Status.UP
                : code >= 300 && code < 400 ? CheckResult.Status.REDIRECT : CheckResult.Status.DOWN;
        var result = new CheckResult(website.getUrl(), status, code, millis, millis == null ? 5000 : millis + 1, error, time);
        return results.saveAndFlush(new StoredCheckResult(website, result, StoredCheckResult.Trigger.MANUAL)).getId();
    }

    private String history(Website website) { return "/api/websites/" + website.getId() + "/checks"; }

    private JsonNode get(String path) throws Exception {
        var response = response(path);
        assertThat(response.statusCode()).withFailMessage(response.body()).isEqualTo(200);
        return json.readTree(response.body());
    }

    private HttpResponse<String> response(String path) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .timeout(Duration.ofSeconds(10)).GET().build(), HttpResponse.BodyHandlers.ofString());
    }

    private void assertDecimal(JsonNode value, String expected) {
        assertThat(new BigDecimal(value.asString())).isEqualByComparingTo(expected);
    }
}
