package io.ramio.check;

import java.net.URI;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.nio.channels.UnresolvedAddressException;
import java.time.Instant;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import javax.net.ssl.SSLException;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.io.ModalCloseable;
import org.springframework.stereotype.Service;

import static io.ramio.check.CheckResult.ErrorType;
import static io.ramio.check.CheckResult.Status;

@Service
public class WebsiteCheckService {
    private final TargetUrlPolicy targetPolicy;
    private final CloseableHttpClient client;
    private final MonitorProperties properties;
    private final ExecutorService executor;

    public WebsiteCheckService(TargetUrlPolicy targetPolicy, CloseableHttpClient monitorHttpClient,
                               MonitorProperties properties, ExecutorService monitorExecutor) {
        this.targetPolicy = targetPolicy;
        this.client = monitorHttpClient;
        this.properties = properties;
        this.executor = monitorExecutor;
    }

    public CheckResult check(String url) {
        URI target = targetPolicy.validate(url);
        HttpGet request = new HttpGet(target);
        Instant checkedAt = Instant.now();
        long started = System.nanoTime();
        Future<Headers> pending;
        try {
            pending = executor.submit(() -> {
                ClassicHttpResponse response = client.executeOpen(null, request, null);
                try {
                    return new Headers(response.getCode(), System.nanoTime());
                } finally {
                    // Abort the connection immediately: never drain a large or slow body.
                    request.cancel();
                    if (response instanceof ModalCloseable closeable) closeable.close(CloseMode.IMMEDIATE);
                    else response.close();
                }
            });
        } catch (RejectedExecutionException exception) {
            throw new MonitoringBusyException();
        }
        try {
            // Bound the caller's wait as well as the HTTP exchange itself.
            long remaining = properties.timeout().toNanos() - (System.nanoTime() - started);
            Headers response = pending.get(Math.max(1, remaining), TimeUnit.NANOSECONDS);
            long responseTime = TimeUnit.NANOSECONDS.toMillis(response.receivedAtNanos() - started);
            int code = response.statusCode();
            Status status = code >= 200 && code < 300 ? Status.UP
                    : code >= 300 && code < 400 ? Status.REDIRECT : Status.DOWN;
            return new CheckResult(target.toString(), status, code, responseTime, elapsedMs(started), null, checkedAt);
        } catch (TimeoutException exception) {
            request.cancel();
            pending.cancel(true);
            return failure(target, started, checkedAt, ErrorType.TIMEOUT);
        } catch (ExecutionException exception) {
            for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
                if (cause instanceof BlockedTargetException) {
                    throw new InvalidTargetException("This hostname does not resolve exclusively to public addresses.");
                }
            }
            return failure(target, started, checkedAt, classify(exception));
        } catch (InterruptedException exception) {
            request.cancel();
            pending.cancel(true);
            Thread.currentThread().interrupt();
            return failure(target, started, checkedAt, ErrorType.INTERRUPTED);
        }
    }

    private record Headers(int statusCode, long receivedAtNanos) {}

    private CheckResult failure(URI target, long started, Instant checkedAt, ErrorType error) {
        return new CheckResult(target.toString(), Status.DOWN, null, null, elapsedMs(started), error, checkedAt);
    }

    private ErrorType classify(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof SocketTimeoutException || cause instanceof TimeoutException) return ErrorType.TIMEOUT;
            if (cause instanceof UnknownHostException || cause instanceof UnresolvedAddressException) return ErrorType.DNS;
            if (cause instanceof SSLException) return ErrorType.TLS;
        }
        return ErrorType.CONNECTION;
    }

    private long elapsedMs(long started) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
    }
}
