package io.ramio.check;

import io.ramio.storage.CheckStorageService;
import io.ramio.storage.StoredCheckResult;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WebsiteCheckController {
    private final WebsiteCheckService service;
    private final CheckStorageService storage;
    private final TargetUrlPolicy targets;
    private final io.ramio.website.WebsiteMonitoringService monitoring;

    public WebsiteCheckController(WebsiteCheckService service, CheckStorageService storage, TargetUrlPolicy targets, io.ramio.website.WebsiteMonitoringService monitoring) {
        this.service = service;
        this.storage = storage;
        this.targets = targets;
        this.monitoring = monitoring;
    }

    @PostMapping("/api/check")
    public CheckResult check(@Valid @RequestBody CheckRequest request) {
        var snapshot = storage.findForCheck(targets.validate(request.url()).toString());
        if (snapshot.isPresent()) return monitoring.check(snapshot.get().id());
        CheckResult result = service.check(request.url());
        // HTTP work finishes before starting the short database transaction.
        if (snapshot.isPresent()) storage.storeForWebsite(snapshot.get(), result, StoredCheckResult.Trigger.MANUAL);
        else storage.store(result, StoredCheckResult.Trigger.MANUAL);
        return result;
    }

    public record CheckRequest(@NotBlank @Size(max = 2048) String url) {}
}
