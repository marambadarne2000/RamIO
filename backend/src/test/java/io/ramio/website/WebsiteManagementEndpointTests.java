package io.ramio.website;

import io.ramio.check.CheckResult;
import io.ramio.check.WebsiteCheckService;
import io.ramio.storage.CheckResultRepository;
import io.ramio.storage.CheckStorageService;
import io.ramio.storage.StoredCheckResult;
import io.ramio.storage.WebsiteRepository;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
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
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class WebsiteManagementEndpointTests {
    @LocalServerPort private int port;
    @Autowired private WebsiteManagementService management;
    @Autowired private WebsiteRepository websites;
    @Autowired private CheckResultRepository results;
    @Autowired private CheckStorageService storage;
    @Autowired private JdbcTemplate jdbc;
    @MockitoBean private WebsiteCheckService monitor;
    private static final HttpClient client = HttpClient.newHttpClient();
    private final JsonMapper json = JsonMapper.builder().build();

    @BeforeEach
    void resetOnlyTheIsolatedTestDatabase() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("ramio_test");
        websites.deleteAll();
        when(monitor.check(anyString())).thenAnswer(invocation -> success(invocation.getArgument(0)));
    }

    @AfterEach
    void cleanTestWebsites() { websites.deleteAll(); }

    @AfterAll
    static void closeClient() { client.close(); }

    @Test
    void createsListsAndReadsNormalizedWebsiteWithoutRunningANetworkCheck() throws Exception {
        var response = request("POST", "/api/websites", "{\"name\":\"  האתר שלי  \",\"url\":\"HTTPS://EXAMPLE.COM:443\"}");
        assertThat(response.statusCode()).isEqualTo(201);
        JsonNode created = json.readTree(response.body());
        long id = created.get("id").asLong();
        assertThat(response.headers().firstValue("Location")).contains("/api/websites/" + id);
        assertThat(created.get("name").asString()).isEqualTo("האתר שלי");
        assertThat(created.get("url").asString()).isEqualTo("https://example.com/");
        assertThat(created.get("paused").asBoolean()).isFalse();
        assertThat(created.get("createdAt").asString()).isEqualTo(created.get("updatedAt").asString());
        assertThat(results.countByWebsiteId(id)).isZero();
        var read = request("GET", "/api/websites/" + id, null);
        assertThat(read.statusCode()).isEqualTo(200);
        assertThat(json.readTree(read.body())).isEqualTo(created);
        var listed = json.readTree(request("GET", "/api/websites", null).body());
        assertThat(listed.size()).isEqualTo(1);
        assertThat(listed.get(0)).isEqualTo(created);
    }

    @Test
    void duplicateUsesCanonicalUrlAndHasAUsefulConflictCode() throws Exception {
        create("First", "https://example.com/");
        var response = request("POST", "/api/websites", "{\"name\":\"Duplicate\",\"url\":\"HTTPS://EXAMPLE.COM:443\"}");
        assertCode(response, 409, "DUPLICATE_URL");
        assertThat(websites.count()).isEqualTo(1);
    }

    @Test
    void renamingAndPausingPreserveHistoryAndUnspecifiedFields() throws Exception {
        long id = create("Original", "https://example.com/a");
        storage.store(success("https://example.com/a"), StoredCheckResult.Trigger.MANUAL);
        var renamed = request("PATCH", "/api/websites/" + id, "{\"name\":\" Renamed \",\"paused\":true}");
        assertThat(renamed.statusCode()).isEqualTo(200);
        JsonNode value = json.readTree(renamed.body());
        assertThat(value.get("name").asString()).isEqualTo("Renamed");
        assertThat(value.get("paused").asBoolean()).isTrue();
        assertThat(value.get("url").asString()).isEqualTo("https://example.com/a");
        assertThat(results.countByWebsiteId(id)).isEqualTo(1);
        var resumed = request("PATCH", "/api/websites/" + id, "{\"paused\":false}");
        assertThat(json.readTree(resumed.body()).get("paused").asBoolean()).isFalse();
        assertThat(json.readTree(resumed.body()).get("name").asString()).isEqualTo("Renamed");
        assertThat(results.countByWebsiteId(id)).isEqualTo(1);
    }

    @Test
    void changingTargetRequiresConfirmationAndResetsOnlyItsHistoryAtomically() throws Exception {
        long id = create("Original", "https://example.com/old");
        long otherId = create("Other", "https://example.com/other");
        storage.store(success("https://example.com/old"), StoredCheckResult.Trigger.MANUAL);
        storage.store(success("https://example.com/other"), StoredCheckResult.Trigger.MANUAL);
        var rejected = request("PATCH", "/api/websites/" + id,
                "{\"name\":\"Changed\",\"url\":\"https://example.com/new\",\"paused\":true}");
        assertCode(rejected, 409, "HISTORY_RESET_REQUIRED");
        assertThat(websites.findById(id).orElseThrow().getName()).isEqualTo("Original");
        assertThat(websites.findById(id).orElseThrow().isPaused()).isFalse();
        assertThat(results.countByWebsiteId(id)).isEqualTo(1);
        var accepted = request("PATCH", "/api/websites/" + id,
                "{\"url\":\"https://example.com/new\",\"confirmHistoryReset\":true}");
        assertThat(accepted.statusCode()).isEqualTo(200);
        assertThat(results.countByWebsiteId(id)).isZero();
        assertThat(results.countByWebsiteId(otherId)).isEqualTo(1);
        assertThat(websites.findById(id).orElseThrow().getTargetRevision()).isEqualTo(1);
    }

    @Test
    void equivalentUrlDoesNotResetHistoryOrRequireConfirmation() throws Exception {
        long id = create("Original", "https://example.com/a");
        storage.store(success("https://example.com/a"), StoredCheckResult.Trigger.MANUAL);
        var response = request("PATCH", "/api/websites/" + id, "{\"url\":\"HTTPS://EXAMPLE.COM:443/a\"}");
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(results.countByWebsiteId(id)).isEqualTo(1);
        assertThat(websites.findById(id).orElseThrow().getTargetRevision()).isZero();
    }

    @Test
    void editingToADuplicateDoesNotDeleteHistory() throws Exception {
        long id = create("First", "https://example.com/a");
        create("Second", "https://example.com/b");
        storage.store(success("https://example.com/a"), StoredCheckResult.Trigger.MANUAL);
        var response = request("PATCH", "/api/websites/" + id,
                "{\"url\":\"https://example.com/b\",\"confirmHistoryReset\":true}");
        assertCode(response, 409, "DUPLICATE_URL");
        assertThat(results.countByWebsiteId(id)).isEqualTo(1);
        assertThat(websites.findById(id).orElseThrow().getUrl()).isEqualTo("https://example.com/a");
    }

    @Test
    void deletingAnExistingWebsiteDeletesItsHistoryAndReturnsNoContent() throws Exception {
        long id = create("Delete me", "https://example.com/delete");
        storage.store(success("https://example.com/delete"), StoredCheckResult.Trigger.MANUAL);
        var response = request("DELETE", "/api/websites/" + id, null);
        assertThat(response.statusCode()).isEqualTo(204);
        assertThat(response.body()).isEmpty();
        assertThat(results.countByWebsiteId(id)).isZero();
        assertCode(request("GET", "/api/websites/" + id, null), 404, "WEBSITE_NOT_FOUND");
        assertCode(request("DELETE", "/api/websites/" + id, null), 404, "WEBSITE_NOT_FOUND");
    }

    @Test
    void missingWebsiteAndMalformedIdsHaveClearErrors() throws Exception {
        assertCode(request("GET", "/api/websites/" + Long.MAX_VALUE, null), 404, "WEBSITE_NOT_FOUND");
        assertCode(request("PATCH", "/api/websites/" + Long.MAX_VALUE, "{\"paused\":true}"), 404, "WEBSITE_NOT_FOUND");
        assertCode(request("GET", "/api/websites/0", null), 400, "INVALID_WEBSITE_REQUEST");
        assertCode(request("GET", "/api/websites/abc", null), 400, "INVALID_PARAMETER");
        assertCode(request("POST", "/api/websites/" + Long.MAX_VALUE + "/checks", null), 404, "WEBSITE_NOT_FOUND");
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "null", "[]", "{", "{\"name\":\"Name\"}",
            "{\"name\":null,\"url\":\"https://example.com\"}",
            "{\"name\":5,\"url\":\"https://example.com\"}",
            "{\"name\":\"  \",\"url\":\"https://example.com\"}",
            "{\"name\":\"Name\",\"url\":false}",
            "{\"name\":\"Name\",\"url\":\"http://localhost\"}",
            "{\"name\":\"Name\",\"url\":\"https://example.com\",\"pause\":true}"})
    void rejectsInvalidCreatePayloadsWithoutCreatingRows(String body) throws Exception {
        assertThat(request("POST", "/api/websites", body).statusCode()).isEqualTo(400);
        assertThat(websites.count()).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "null", "[]", "{\"name\":null}", "{\"url\":null}",
            "{\"paused\":null}", "{\"paused\":\"true\"}", "{\"paused\":1}", "{\"name\":\" \"}",
            "{\"confirmHistoryReset\":true}", "{\"paused\":true,\"confirmHistoryReset\":null}",
            "{\"paused\":true,\"typo\":1}"})
    void rejectsInvalidPatchPayloadsWithoutChangingTheWebsite(String body) throws Exception {
        long id = create("Unchanged", "https://example.com/original");
        assertCode(request("PATCH", "/api/websites/" + id, body), 400, "INVALID_WEBSITE_REQUEST");
        var website = websites.findById(id).orElseThrow();
        assertThat(website.getName()).isEqualTo("Unchanged");
        assertThat(website.isPaused()).isFalse();
    }

    @Test
    void rejectsOverlongNamesAndControlCharacters() throws Exception {
        for (String name : List.of("a".repeat(121), "bad\nname")) {
            assertCode(request("POST", "/api/websites", json.writeValueAsString(Map.of("name", name, "url", "https://example.com/"))),
                    400, "INVALID_WEBSITE_REQUEST");
        }
    }

    @Test
    void pausedWebsitesCountTowardTheLimitButExistingSitesCanStillBeChecked() throws Exception {
        for (int i = 0; i < 10; i++) create("Site " + i, "https://example.com/cap/" + i);
        long id = management.list().getFirst().id();
        request("PATCH", "/api/websites/" + id, "{\"paused\":true}");
        assertCode(request("POST", "/api/websites", "{\"name\":\"Extra\",\"url\":\"https://example.com/extra\"}"),
                409, "WEBSITE_LIMIT");
        assertCode(request("POST", "/api/check", "{\"url\":\"https://example.com/auto\"}"), 409, "WEBSITE_LIMIT");
        assertThat(request("POST", "/api/websites/" + id + "/checks", null).statusCode()).isEqualTo(200);
        assertThat(results.countByWebsiteId(id)).isEqualTo(1);
        assertThat(websites.count()).isEqualTo(10);
    }

    @Test
    void concurrentRequestsCannotExceedTheLastAvailableSlot() throws Exception {
        for (int i = 0; i < 9; i++) create("Site " + i, "https://example.com/cap/" + i);
        try (var executor = Executors.newFixedThreadPool(4)) {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<Integer>>();
            for (int i = 0; i < 6; i++) {
                final int number = i;
                futures.add(executor.submit(() -> request("POST", "/api/websites", json.writeValueAsString(
                        Map.of("name", "Concurrent", "url", "https://example.com/concurrent/" + number))).statusCode()));
            }
            var statuses = new java.util.ArrayList<Integer>();
            for (var future : futures) statuses.add(future.get(15, java.util.concurrent.TimeUnit.SECONDS));
            assertThat(statuses).containsOnly(201, 409);
            assertThat(statuses.stream().filter(code -> code == 201).count()).isEqualTo(1);
        }
        assertThat(websites.count()).isEqualTo(10);
    }

    @Test
    void concurrentDuplicateCreationReturnsOneCreationAndOneConflict() throws Exception {
        try (var executor = Executors.newFixedThreadPool(2)) {
            var task = (java.util.concurrent.Callable<Integer>) () -> request("POST", "/api/websites",
                    "{\"name\":\"Same\",\"url\":\"https://example.com/same\"}").statusCode();
            var first = executor.submit(task);
            var second = executor.submit(task);
            assertThat(List.of(first.get(10, java.util.concurrent.TimeUnit.SECONDS), second.get(10, java.util.concurrent.TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(201, 409);
        }
        assertThat(websites.count()).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"saved", "legacy"})
    void inFlightResultCannotBeSavedAfterUrlChangedAndChangedBack(String route) throws Exception {
        String original = "https://example.com/original";
        long id = create("Changing", original);
        when(monitor.check(original)).thenAnswer(invocation -> {
            management.patch(id, new WebsiteManagementService.Patch(null, "https://example.com/intermediate", null, true));
            management.patch(id, new WebsiteManagementService.Patch(null, original, null, true));
            return success(original);
        });
        var response = route.equals("saved") ? request("POST", "/api/websites/" + id + "/checks", null)
                : request("POST", "/api/check", json.writeValueAsString(Map.of("url", original)));
        assertCode(response, 409, "WEBSITE_CHANGED");
        assertThat(results.countByWebsiteId(id)).isZero();
        assertThat(websites.findById(id).orElseThrow().getTargetRevision()).isEqualTo(2);
    }

    @ParameterizedTest
    @ValueSource(strings = {"saved", "legacy"})
    void deletedWebsiteIsNotRecreatedByAnInFlightCheck(String route) throws Exception {
        String url = "https://example.com/deleted";
        long id = create("Deleting", url);
        when(monitor.check(url)).thenAnswer(invocation -> { management.delete(id); return success(url); });
        var response = route.equals("saved") ? request("POST", "/api/websites/" + id + "/checks", null)
                : request("POST", "/api/check", json.writeValueAsString(Map.of("url", url)));
        assertCode(response, 409, "WEBSITE_CHANGED");
        assertThat(websites.findById(id)).isEmpty();
        assertThat(websites.count()).isZero();
    }

    private long create(String name, String url) { return management.create(name, url).id(); }

    private CheckResult success(String url) {
        return new CheckResult(url, CheckResult.Status.UP, 200, 10L, 11, null, Instant.now());
    }

    private void assertCode(HttpResponse<String> response, int status, String code) {
        assertThat(response.statusCode()).withFailMessage(response.body()).isEqualTo(status);
        assertThat(response.headers().firstValue("content-type").orElse("")).startsWith("application/problem+json");
        assertThat(json.readTree(response.body()).get("code").asString()).isEqualTo(code);
    }

    private HttpResponse<String> request(String method, String path, String body) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .timeout(Duration.ofSeconds(15));
        if (body != null) builder.header("Content-Type", "application/json");
        var request = builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(body)).build();
        return client.send(request, HttpResponse.BodyHandlers.ofString());
    }
}
