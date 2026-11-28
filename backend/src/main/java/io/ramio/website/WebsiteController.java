package io.ramio.website;

import java.net.URI;
import java.util.List;
import java.util.Set;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import io.ramio.check.CheckResult;

@RestController
@RequestMapping("/api/websites")
public class WebsiteController {
    private final WebsiteManagementService service;
    private final WebsiteMonitoringService monitoring;
    public WebsiteController(WebsiteManagementService service, WebsiteMonitoringService monitoring) {
        this.service = service;
        this.monitoring = monitoring;
    }

    @PostMapping("/{id}/checks")
    public CheckResult check(@PathVariable Long id) { return monitoring.check(id); }

    @PostMapping
    public ResponseEntity<WebsiteView> create(@RequestBody JsonNode body) {
        object(body, Set.of("name", "url"));
        var website = service.create(text(body, "name", true), text(body, "url", true));
        return ResponseEntity.created(URI.create("/api/websites/" + website.id())).body(website);
    }

    @GetMapping
    public List<WebsiteView> list() { return service.list(); }

    @GetMapping("/{id}")
    public WebsiteView get(@PathVariable Long id) { return service.get(id); }

    @PatchMapping("/{id}")
    public WebsiteView patch(@PathVariable Long id, @RequestBody JsonNode body) {
        object(body, Set.of("name", "url", "paused", "confirmHistoryReset"));
        if (!body.has("name") && !body.has("url") && !body.has("paused")) {
            throw WebsiteProblemException.invalid("Provide name, url or paused to update.");
        }
        return service.patch(id, new WebsiteManagementService.Patch(text(body, "name", false),
                text(body, "url", false), bool(body, "paused"), Boolean.TRUE.equals(bool(body, "confirmHistoryReset"))));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    private void object(JsonNode body, Set<String> allowed) {
        if (body == null || !body.isObject() || !allowed.containsAll(body.propertyNames())) {
            throw WebsiteProblemException.invalid("Provide a JSON object containing only the supported fields.");
        }
    }

    private String text(JsonNode body, String field, boolean required) {
        if (!body.has(field)) {
            if (required) throw WebsiteProblemException.invalid("The " + field + " field is required.");
            return null;
        }
        if (!body.get(field).isString()) throw WebsiteProblemException.invalid(field + " must be a non-null string.");
        return body.get(field).asString();
    }

    private Boolean bool(JsonNode body, String field) {
        if (!body.has(field)) return null;
        if (!body.get(field).isBoolean()) throw WebsiteProblemException.invalid(field + " must be a non-null boolean.");
        return body.get(field).asBoolean();
    }
}
