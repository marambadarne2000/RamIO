package io.ramio.check;

import java.time.Instant;

public record CheckResult(String url, Status status, Integer httpStatus, Long responseTimeMs,
                          long attemptDurationMs, ErrorType errorType, Instant checkedAt) {
    public enum Status { UP, REDIRECT, DOWN }
    public enum ErrorType { TIMEOUT, DNS, TLS, CONNECTION, INTERRUPTED }
}
