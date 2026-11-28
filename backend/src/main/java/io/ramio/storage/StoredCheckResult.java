package io.ramio.storage;

import io.ramio.check.CheckResult;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "check_results")
public class StoredCheckResult {
    public enum Trigger { MANUAL, SCHEDULED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "website_id", nullable = false)
    private Website website;
    @Column(name = "checked_at", nullable = false)
    private Instant checkedAt;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private CheckResult.Status status;
    @Column(name = "http_status")
    private Integer httpStatus;
    @Column(name = "response_time_ms")
    private Long responseTimeMs;
    @Column(name = "attempt_duration_ms", nullable = false)
    private long attemptDurationMs;
    @Enumerated(EnumType.STRING)
    @Column(name = "error_type", length = 24)
    private CheckResult.ErrorType errorType;
    @Enumerated(EnumType.STRING)
    @Column(name = "trigger_source", nullable = false, length = 16)
    private Trigger trigger;

    protected StoredCheckResult() {}

    public StoredCheckResult(Website website, CheckResult result, Trigger trigger) {
        this.website = website;
        this.checkedAt = result.checkedAt();
        this.status = result.status();
        this.httpStatus = result.httpStatus();
        this.responseTimeMs = result.responseTimeMs();
        this.attemptDurationMs = result.attemptDurationMs();
        this.errorType = result.errorType();
        this.trigger = trigger;
    }

    public Long getId() { return id; }
    public Website getWebsite() { return website; }
    public Instant getCheckedAt() { return checkedAt; }
    public CheckResult.Status getStatus() { return status; }
    public Integer getHttpStatus() { return httpStatus; }
    public Long getResponseTimeMs() { return responseTimeMs; }
    public long getAttemptDurationMs() { return attemptDurationMs; }
    public CheckResult.ErrorType getErrorType() { return errorType; }
    public Trigger getTrigger() { return trigger; }
}
