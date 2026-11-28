package io.ramio.storage;

import io.ramio.check.CheckResult;
import io.ramio.check.WebsiteCheckService;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.CannotCreateTransactionException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class StorageFailureEndpointTests {
    @LocalServerPort private int port;
    @MockitoBean private WebsiteCheckService monitor;
    @MockitoBean private CheckStorageService storage;

    @Test
    void doesNotReportSuccessWhenTheMeasurementCannotBeCommitted() throws Exception {
        when(monitor.check("https://example.com")).thenReturn(new CheckResult("https://example.com/",
                CheckResult.Status.UP, 200, 15L, 15, null, Instant.now()));
        when(storage.store(any(), any())).thenThrow(new CannotCreateTransactionException("private-db-diagnostic"));
        try (var client = HttpClient.newHttpClient()) {
            var response = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/check"))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("{\"url\":\"https://example.com\"}")).build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(503);
            assertThat(response.headers().firstValue("Retry-After")).contains("1");
            assertThat(response.body()).contains("Storage unavailable").doesNotContain("private-db-diagnostic", "password");
        }
    }
}
