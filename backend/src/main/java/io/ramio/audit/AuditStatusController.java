package io.ramio.audit;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AuditStatusController {
    private final AuditService service;
    public AuditStatusController(AuditService service) { this.service = service; }
    @GetMapping("/api/audits/active")
    public Map<String, Object> active() { return service.active(); }
}
