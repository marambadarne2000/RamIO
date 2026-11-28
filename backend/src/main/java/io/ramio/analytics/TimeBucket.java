package io.ramio.analytics;

import java.math.BigDecimal;
import java.time.Instant;

public record TimeBucket(Instant from, Instant to, long totalChecks, long successfulChecks, long redirectChecks,
                         long failedChecks, long networkFailures, long responseTimeSamples, BigDecimal avgResponseTimeMs) {}
