package io.ramio.analytics;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AnalyticsController {
    private final AnalyticsService analytics;
    public AnalyticsController(AnalyticsService analytics) { this.analytics = analytics; }

    @GetMapping("/api/websites/{id}/checks")
    public CheckHistoryView history(@PathVariable Long id, @RequestParam(required = false) String from,
                                     @RequestParam(required = false) String to, @RequestParam(required = false) String limit,
                                     @RequestParam(required = false) String offset) {
        return analytics.history(id, from, to, limit, offset);
    }

    @GetMapping("/api/dashboard")
    public DashboardView dashboard(@RequestParam(required = false) String from, @RequestParam(required = false) String to) {
        return analytics.dashboard(from, to);
    }
}
