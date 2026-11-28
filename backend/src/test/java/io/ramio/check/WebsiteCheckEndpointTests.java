package io.ramio.check;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.beans.factory.annotation.Autowired;
import io.ramio.storage.WebsiteRepository;
import io.ramio.storage.CheckResultRepository;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.when;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"ramio.monitor.timeout=600ms", "ramio.monitor.connect-timeout=300ms"})
class WebsiteCheckEndpointTests {
    @LocalServerPort
    private int port;

    // The loopback exception exists ONLY in test code, never in production configuration.
    @MockitoBean
    private TargetUrlPolicy targetPolicy;

    @MockitoBean
    private PublicDnsResolver dnsResolver;

    @Autowired
    private WebsiteRepository websites;
    @Autowired
    private CheckResultRepository storedResults;

    private static HttpServer fixture;
    private static ExecutorService executor;
    private static HttpClient apiClient;
    private static String baseUrl;
    private static final AtomicInteger redirectedRequests = new AtomicInteger();
    private static volatile java.util.concurrent.CountDownLatch slowBodyRelease;
    private final JsonMapper json = JsonMapper.builder().build();

    @AfterEach
    void cleanOnlyFixtureWebsites() {
        for (String path : Set.of("/ok", "/error", "/missing", "/redirect", "/slow", "/slow-body")) {
            websites.findByUrl(baseUrl + path).ifPresent(website -> websites.deleteById(website.getId()));
        }
    }

    @BeforeAll
    static void startFixture() throws IOException {
        fixture = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        executor = Executors.newVirtualThreadPerTaskExecutor();
        fixture.setExecutor(executor);
        fixture.createContext("/ok", exchange -> {
            assertThat(exchange.getRequestMethod()).isEqualTo("GET");
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        fixture.createContext("/error", exchange -> {
            exchange.sendResponseHeaders(503, -1);
            exchange.close();
        });
        fixture.createContext("/missing", exchange -> {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        fixture.createContext("/redirect", exchange -> {
            exchange.getResponseHeaders().add("Location", baseUrl + "/destination");
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
        fixture.createContext("/destination", exchange -> {
            redirectedRequests.incrementAndGet();
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        fixture.createContext("/slow", exchange -> {
            try {
                Thread.sleep(2000);
                exchange.sendResponseHeaders(200, -1);
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
            } finally { exchange.close(); }
        });
        fixture.createContext("/slow-body", exchange -> {
            try {
                exchange.sendResponseHeaders(200, 0);
                exchange.getResponseBody().write('x');
                exchange.getResponseBody().flush();
                if (!slowBodyRelease.await(10, java.util.concurrent.TimeUnit.SECONDS)) {
                    throw new IOException("Test did not release the response body");
                }
                exchange.getResponseBody().write('y');
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
            } catch (IOException ignored) {
                // The monitor is expected to cancel the response body.
            } finally { exchange.close(); }
        });
        fixture.start();
        baseUrl = "http://127.0.0.1:" + fixture.getAddress().getPort();
        apiClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    }

    @AfterAll
    static void stopFixture() {
        fixture.stop(0);
        executor.shutdownNow();
        apiClient.close();
    }

    @BeforeEach
    void approveOnlyFixtureTargets() throws Exception {
        when(dnsResolver.resolve(anyString(), anyInt())).thenAnswer(invocation -> {
            String host = invocation.getArgument(0);
            int targetPort = invocation.getArgument(1);
            if (!host.equals("127.0.0.1") || targetPort != fixture.getAddress().getPort()) {
                throw new BlockedTargetException();
            }
            return java.util.List.of(new InetSocketAddress("127.0.0.1", targetPort));
        });
        Set<String> fixtureUrls = Set.of("/ok", "/error", "/missing", "/redirect", "/slow", "/slow-body")
                .stream().map(path -> baseUrl + path).collect(java.util.stream.Collectors.toSet());
        var productionPolicy = new TargetUrlPolicy(new MonitorProperties(null, null, null));
        when(targetPolicy.validate(anyString())).thenAnswer(invocation -> {
            String value = invocation.getArgument(0);
            return fixtureUrls.contains(value) ? URI.create(value) : productionPolicy.validate(value);
        });
    }

    @Test
    void successfulCheckReturnsMeasuredTimeAndTimestamp() throws Exception {
        var response = check("/ok");
        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode result = json.readTree(response.body());
        assertThat(result.get("status").asString()).isEqualTo("UP");
        assertThat(result.get("httpStatus").asInt()).isEqualTo(200);
        assertThat(result.get("responseTimeMs").asLong()).isGreaterThanOrEqualTo(0);
        assertThat(result.get("errorType").isNull()).isTrue();
        assertThat(Instant.parse(result.get("checkedAt").asString())).isBeforeOrEqualTo(Instant.now());
        var savedWebsite = websites.findByUrl(baseUrl + "/ok").orElseThrow();
        assertThat(storedResults.countByWebsiteId(savedWebsite.getId())).isGreaterThanOrEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/error", "/missing"})
    void httpFailureIsAValidMeasurementRatherThanAnApiFailure(String path) throws Exception {
        var response = check(path);
        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode result = json.readTree(response.body());
        assertThat(result.get("status").asString()).isEqualTo("DOWN");
        assertThat(result.get("httpStatus").asInt()).isEqualTo(path.equals("/error") ? 503 : 404);
        assertThat(result.get("responseTimeMs").isNull()).isFalse();
        assertThat(result.get("errorType").isNull()).isTrue();
    }

    @Test
    void redirectIsReportedWithoutVisitingItsDestination() throws Exception {
        redirectedRequests.set(0);
        JsonNode result = json.readTree(check("/redirect").body());
        assertThat(result.get("status").asString()).isEqualTo("REDIRECT");
        assertThat(result.get("httpStatus").asInt()).isEqualTo(302);
        assertThat(redirectedRequests.get()).isZero();
    }

    @Test
    void delayedHeadersTimeOutWithoutInventingAStatusCodeOrResponseTime() throws Exception {
        long started = System.nanoTime();
        JsonNode result = json.readTree(check("/slow").body());
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofMillis(1800));
        assertThat(result.get("status").asString()).isEqualTo("DOWN");
        assertThat(result.get("errorType").asString()).isEqualTo("TIMEOUT");
        assertThat(result.get("httpStatus").isNull()).isTrue();
        assertThat(result.get("responseTimeMs").isNull()).isTrue();
        assertThat(result.get("attemptDurationMs").asLong()).isGreaterThanOrEqualTo(0);
    }

    @Test
    void returnsAfterHeadersWithoutWaitingForTheSlowBody() throws Exception {
        slowBodyRelease = new java.util.concurrent.CountDownLatch(1);
        try {
            var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/check"))
                    .header("Content-Type", "application/json").timeout(Duration.ofSeconds(10))
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(
                            java.util.Map.of("url", baseUrl + "/slow-body")))).build();
            // Body completion is impossible until AFTER the API has returned and saved its result.
            var response = apiClient.sendAsync(request, HttpResponse.BodyHandlers.ofString())
                    .get(8, java.util.concurrent.TimeUnit.SECONDS);
            assertThat(response.statusCode()).isEqualTo(200);
            JsonNode result = json.readTree(response.body());
            assertThat(result.get("status").asString()).isEqualTo("UP");
            assertThat(result.get("httpStatus").asInt()).isEqualTo(200);
            assertThat(result.get("responseTimeMs").asLong()).isLessThan(600);
            assertThat(slowBodyRelease.getCount()).isEqualTo(1);
        } finally { slowBodyRelease.countDown(); }
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"url\":null}", "{\"url\":\"\"}", "{\"url\":\"http://localhost\"}",
            "{\"url\":\"https://unapproved.test\"}", "{", "null"})
    void rejectsBadRequestsWithConsistentProblemDetails(String body) throws Exception {
        var response = post(body);
        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.headers().firstValue("content-type").orElse("")).startsWith("application/problem+json");
        JsonNode problem = json.readTree(response.body());
        assertThat(problem.get("title").asString()).isEqualTo("Invalid check request");
        assertThat(problem.get("status").asInt()).isEqualTo(400);
        assertThat(problem.has("stackTrace")).isFalse();
    }

    private HttpResponse<String> check(String path) throws Exception {
        return post(json.writeValueAsString(java.util.Map.of("url", baseUrl + path)));
    }

    private HttpResponse<String> post(String body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/check"))
                .header("Content-Type", "application/json")
                .timeout(Duration.ofSeconds(5))
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        return apiClient.send(request, HttpResponse.BodyHandlers.ofString());
    }
}
