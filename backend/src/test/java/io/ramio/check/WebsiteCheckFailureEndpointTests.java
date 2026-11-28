package io.ramio.check;

import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.KeyStore;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import io.ramio.storage.WebsiteRepository;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ActiveProfiles("test")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"ramio.monitor.timeout=1200ms", "ramio.monitor.connect-timeout=800ms"})
class WebsiteCheckFailureEndpointTests {
    @LocalServerPort
    private int port;
    @MockitoBean
    private TargetUrlPolicy targetPolicy;
    @MockitoBean
    private PublicDnsResolver resolver;
    @Autowired
    @Qualifier("monitorExecutor")
    private ExecutorService monitorExecutor;
    @Autowired
    private WebsiteRepository websites;
    private final Set<String> checkedTargets = new java.util.HashSet<>();

    @AfterEach
    void cleanOnlyFixtureWebsites() {
        for (String url : checkedTargets) {
            websites.findByUrl(url).ifPresent(website -> websites.deleteById(website.getId()));
        }
    }

    private static HttpsServer https;
    private static ExecutorService fixtureExecutor;
    private static HttpClient apiClient;
    private final JsonMapper json = JsonMapper.builder().build();

    @BeforeAll
    static void startUntrustedHttpsFixture() throws Exception {
        var keys = KeyStore.getInstance("PKCS12");
        try (var stream = WebsiteCheckFailureEndpointTests.class.getResourceAsStream("/fixtures/untrusted-test.p12")) {
            keys.load(stream, "test-only".toCharArray());
        }
        var managers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        managers.init(keys, "test-only".toCharArray());
        var context = SSLContext.getInstance("TLS");
        context.init(managers.getKeyManagers(), null, null);
        https = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        https.setHttpsConfigurator(new HttpsConfigurator(context));
        fixtureExecutor = Executors.newVirtualThreadPerTaskExecutor();
        https.setExecutor(fixtureExecutor);
        https.createContext("/", exchange -> { exchange.sendResponseHeaders(200, -1); exchange.close(); });
        https.start();
        apiClient = HttpClient.newHttpClient();
    }

    @AfterAll
    static void stopFixtures() {
        https.stop(0);
        fixtureExecutor.shutdownNow();
        apiClient.close();
    }

    @BeforeEach
    void isolateAllTargetsAndDnsInTestCode() throws Exception {
        Set<String> hosts = Set.of("missing.fixture.test", "private.fixture.test", "closed.fixture.test",
                "tls.fixture.test", "slow.fixture.test");
        when(targetPolicy.validate(anyString())).thenAnswer(invocation -> {
            URI target = URI.create(invocation.getArgument(0));
            if (!hosts.contains(target.getHost())) throw new InvalidTargetException("Not a test fixture");
            return target;
        });
        when(resolver.resolve(anyString(), anyInt())).thenAnswer(invocation -> {
            String host = invocation.getArgument(0);
            int targetPort = invocation.getArgument(1);
            if (!hosts.contains(host)) throw new BlockedTargetException();
            return List.of(new InetSocketAddress(InetAddress.getLoopbackAddress(), targetPort));
        });
    }

    @Test
    void dnsFailureReturnsSanitizedStructuredResult() throws Exception {
        when(resolver.resolve(eq("missing.fixture.test"), anyInt()))
                .thenThrow(new UnknownHostException("internal-diagnostic-must-not-leak"));
        var response = post("http://missing.fixture.test/");
        assertFailure(response, "DNS");
        assertThat(response.body()).doesNotContain("internal-diagnostic", "UnknownHostException", "stackTrace");
    }

    @Test
    void privateDnsAnswerIsAnInvalidTargetRatherThanAWebsiteOutage() throws Exception {
        when(resolver.resolve(eq("private.fixture.test"), anyInt())).thenThrow(new BlockedTargetException());
        var response = post("http://private.fixture.test/");
        assertThat(response.statusCode()).isEqualTo(400);
        JsonNode result = json.readTree(response.body());
        assertThat(result.get("title").asString()).isEqualTo("Invalid check request");
        assertThat(response.body()).doesNotContain("UnknownHostException", "stackTrace");
    }

    @Test
    void refusedConnectionIsReportedWithoutAnInventedHttpStatus() throws Exception {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            closedPort = socket.getLocalPort();
        }
        assertFailure(post("http://closed.fixture.test:" + closedPort + "/"), "CONNECTION");
    }

    @Test
    void selfSignedHttpsIsRejectedUsingNormalCertificateVerification() throws Exception {
        assertFailure(post("https://tls.fixture.test:" + https.getAddress().getPort() + "/"), "TLS");
    }

    @Test
    void stalledDnsCannotHoldTheApiBeyondItsDeadline() throws Exception {
        // Measure the monitoring deadline, excluding first-request framework/JIT initialization.
        when(resolver.resolve(eq("missing.fixture.test"), anyInt())).thenThrow(new UnknownHostException("warmup"));
        assertFailure(post("http://missing.fixture.test/"), "DNS");
        CountDownLatch interrupted = new CountDownLatch(1);
        when(resolver.resolve(eq("slow.fixture.test"), anyInt())).thenAnswer(invocation -> {
            try {
                new CountDownLatch(1).await();
                throw new AssertionError("Unreachable");
            } catch (InterruptedException exception) {
                interrupted.countDown();
                Thread.currentThread().interrupt();
                throw new UnknownHostException("DNS interrupted");
            }
        });
        long started = System.nanoTime();
        assertFailure(post("http://slow.fixture.test/"), "TIMEOUT");
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofMillis(2500));
        assertThat(interrupted.await(2, TimeUnit.SECONDS)).isTrue();
    }

    @Test
    void saturatedWorkersRejectNewWorkWithRetryAfterInsteadOfQueuingWithoutLimit() throws Exception {
        CountDownLatch entered = new CountDownLatch(4);
        CountDownLatch release = new CountDownLatch(1);
        var slots = new java.util.ArrayList<Future<?>>();
        try {
            for (int i = 0; i < 4; i++) {
                slots.add(monitorExecutor.submit(() -> {
                    entered.countDown();
                    try { release.await(); } catch (InterruptedException exception) { Thread.currentThread().interrupt(); }
                }));
            }
            assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
            var response = post("http://slow.fixture.test/");
            assertThat(response.statusCode()).isEqualTo(503);
            assertThat(response.headers().firstValue("Retry-After")).contains("1");
            assertThat(json.readTree(response.body()).get("title").asString()).isEqualTo("Monitoring busy");
        } finally {
            release.countDown();
            for (Future<?> slot : slots) slot.get(2, TimeUnit.SECONDS);
        }
    }

    private void assertFailure(HttpResponse<String> response, String errorType) {
        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode result = json.readTree(response.body());
        assertThat(result.get("status").asString()).isEqualTo("DOWN");
        assertThat(result.get("errorType").asString()).isEqualTo(errorType);
        assertThat(result.get("httpStatus").isNull()).isTrue();
        assertThat(result.get("responseTimeMs").isNull()).isTrue();
        assertThat(result.get("attemptDurationMs").asLong()).isGreaterThanOrEqualTo(0);
    }

    private HttpResponse<String> post(String target) throws Exception {
        checkedTargets.add(target);
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/check"))
                .header("Content-Type", "application/json").timeout(Duration.ofSeconds(5))
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(java.util.Map.of("url", target))))
                .build();
        return apiClient.send(request, HttpResponse.BodyHandlers.ofString());
    }
}
