package io.ramio.analytics;

import java.math.BigDecimal;
import java.time.Instant;

public record CheckStatistics(long totalChecks, long successfulChecks, long redirectChecks, long failedChecks,
                              long networkFailures, long responseTimeSamples, BigDecimal successRatePercent,
                              BigDecimal avgResponseTimeMs, Instant firstCheckAt, Instant lastCheckAt) {}
