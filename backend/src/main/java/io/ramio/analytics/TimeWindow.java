package io.ramio.analytics;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.time.format.DateTimeParseException;

public record TimeWindow(Instant from, Instant to, int bucketSeconds) {
    public static TimeWindow parse(String fromValue, String toValue, Instant now) {
        Instant to = toValue == null ? now.truncatedTo(ChronoUnit.MICROS) : timestamp(toValue);
        Instant from = fromValue == null ? to.minus(Duration.ofDays(1)) : timestamp(fromValue);
        if (from.isBefore(Instant.parse("0001-01-01T00:00:00Z"))
                || !to.isBefore(Instant.parse("+10000-01-01T00:00:00Z"))) {
            throw new AnalyticsProblemException("Timestamp years must be between 0001 and 9999.");
        }
        Duration duration = Duration.between(from, to);
        if (duration.isNegative() || duration.isZero() || duration.compareTo(Duration.ofDays(30)) > 0) {
            throw new AnalyticsProblemException("The time range must have from < to and span at most 30 days.");
        }
        return new TimeWindow(from, to, duration.compareTo(Duration.ofDays(1)) <= 0 ? 3600 : 86400);
    }

    private static Instant timestamp(String value) {
        try {
            OffsetDateTime parsed = OffsetDateTime.parse(value);
            Instant instant = parsed.toInstant().truncatedTo(ChronoUnit.MICROS);
            if (instant.isBefore(Instant.parse("0001-01-01T00:00:00Z"))
                    || !instant.isBefore(Instant.parse("+10000-01-01T00:00:00Z"))) {
                throw new AnalyticsProblemException("Timestamp years must be between 0001 and 9999.");
            }
            return instant;
        } catch (DateTimeParseException exception) {
            throw new AnalyticsProblemException("Use an ISO-8601 timestamp with an explicit timezone for from and to.");
        }
    }

    public static int integer(String value, int defaultValue, int minimum, int maximum, String name) {
        if (value == null) return defaultValue;
        try {
            int number = Integer.parseInt(value);
            if (number < minimum || number > maximum) throw new NumberFormatException();
            return number;
        } catch (NumberFormatException exception) {
            throw new AnalyticsProblemException(name + " must be an integer between " + minimum + " and " + maximum + ".");
        }
    }
}
