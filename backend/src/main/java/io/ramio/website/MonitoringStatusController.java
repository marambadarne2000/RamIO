package io.ramio.website;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MonitoringStatusController {
    private final boolean enabled;
    private final java.time.Duration startupDelay;
    private final java.time.Duration sweepDelay;
    public MonitoringStatusController(@Value("${ramio.scheduler.enabled:true}") boolean enabled,
            @Value("${ramio.scheduler.startup-delay:PT5M}") java.time.Duration startupDelay,
            @Value("${ramio.scheduler.sweep-delay:PT15S}") java.time.Duration sweepDelay) {
        this.enabled = enabled;
        this.startupDelay = startupDelay;
        this.sweepDelay = sweepDelay;
    }

    @GetMapping("/api/monitoring")
    public Status status() { return new Status(enabled, 300, startupDelay.toSeconds(), sweepDelay.toSeconds()); }

    public record Status(boolean enabled, int intervalSeconds, long startupDelaySeconds, long sweepDelaySeconds) {}
}
