package io.ramio.analytics;

import io.ramio.check.CheckResult;
import io.ramio.storage.StoredCheckResult;
import java.time.Instant;

public record StoredCheckView(Long id, Instant checkedAt, CheckResult.Status status, Integer httpStatus,
                              Long responseTimeMs, long attemptDurationMs, CheckResult.ErrorType errorType,
                              StoredCheckResult.Trigger trigger) {
    public static StoredCheckView from(StoredCheckResult result) {
        return new StoredCheckView(result.getId(), result.getCheckedAt(), result.getStatus(), result.getHttpStatus(),
                result.getResponseTimeMs(), result.getAttemptDurationMs(), result.getErrorType(), result.getTrigger());
    }
}
