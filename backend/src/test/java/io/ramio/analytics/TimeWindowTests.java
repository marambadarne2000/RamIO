package io.ramio.analytics;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TimeWindowTests {
    private final Instant now = Instant.parse("2026-11-16T12:00:00Z");

    @Test
    void defaultsToTheLast24HoursAndUsesDailyBucketsForLongerRanges() {
        var window = TimeWindow.parse(null, null, now);
        assertThat(window.from()).isEqualTo(now.minusSeconds(86400));
        assertThat(window.to()).isEqualTo(now);
        assertThat(window.bucketSeconds()).isEqualTo(3600);
        assertThat(TimeWindow.parse("2026-11-01T12:00:00Z", null, now).bucketSeconds()).isEqualTo(86400);
    }

    @Test
    void convertsExplicitTimezoneAndNormalizesToDatabasePrecision() {
        var window = TimeWindow.parse("2026-11-16T13:00:00.123456789+02:00", "2026-11-16T14:00:00+02:00", now);
        assertThat(window.from()).isEqualTo(Instant.parse("2026-11-16T11:00:00.123456Z"));
        assertThat(window.to()).isEqualTo(now);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "yesterday", "2026-11-16", "2026-11-16T12:00:00", "2026-02-30T00:00:00Z",
            "+10000-01-01T00:00:00Z", "0000-01-01T00:00:00Z", "2026-11-16T12:00:00Z", "2026-11-17T12:00:00Z",
            "2026-10-16T12:00:00Z"})
    void rejectsInvalidFromValuesOrRanges(String value) {
        assertThatThrownBy(() -> TimeWindow.parse(value, null, now)).isInstanceOf(AnalyticsProblemException.class);
    }

    @Test
    void validatesPaginationAndSupportsAThirtyDayRange() {
        assertThat(TimeWindow.parse("2026-10-17T12:00:00Z", null, now).bucketSeconds()).isEqualTo(86400);
        assertThat(TimeWindow.integer(null, 100, 1, 100, "limit")).isEqualTo(100);
        assertThat(TimeWindow.integer("1", 100, 1, 100, "limit")).isEqualTo(1);
        for (String value : new String[]{"", "0", "101", "-1", "1.5", "bad", "99999999999999999"}) {
            assertThatThrownBy(() -> TimeWindow.integer(value, 100, 1, 100, "limit"))
                    .isInstanceOf(AnalyticsProblemException.class);
        }
    }
}
