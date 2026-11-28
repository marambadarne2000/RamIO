package io.ramio.audit;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/websites/{websiteId}/audit")
public class AuditController {
    private final AuditService service;
    public AuditController(AuditService service) { this.service=service; }
    @PostMapping public ResponseEntity<Map<String,Object>> start(@PathVariable Long websiteId) { return ResponseEntity.accepted().body(service.start(websiteId)); }
    @PostMapping("/browser") public ResponseEntity<Map<String,Object>> startBrowser(@PathVariable Long websiteId) { return ResponseEntity.accepted().body(service.startBrowser(websiteId)); }
    @GetMapping("/browser") public Map<String,Object> latestBrowser(@PathVariable Long websiteId) { return service.latestBrowser(websiteId); }
    @GetMapping public Map<String,Object> latest(@PathVariable Long websiteId) { return service.latest(websiteId); }
    @PostMapping("/browser/cancel") public Map<String,Object> cancelBrowser(@PathVariable Long websiteId,@RequestParam Long reportId){return service.cancelBrowser(websiteId,reportId);}
}
