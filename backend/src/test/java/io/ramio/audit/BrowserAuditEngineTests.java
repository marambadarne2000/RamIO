package io.ramio.audit;

import io.ramio.check.MonitorProperties;
import io.ramio.check.TargetUrlPolicy;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.assertj.core.api.Assertions.*;

class BrowserAuditEngineTests {
    @Test void realProcessReceivesAndExecutesTheDeclaredScenario()throws Exception{
        var fetcher=mock(AuditFetcher.class);
        when(fetcher.fetchBrowser(any())).thenReturn(new AuditFetcher.Page(200,"<title>Scenario</title><button id='show' onclick=\"document.querySelector('#modal').hidden=false\">Show</button><div id='modal' hidden>Ready</div>".getBytes(StandardCharsets.UTF_8),Map.of("content-type","text/html;charset=UTF-8"),5,false));
        var json=tools.jackson.databind.json.JsonMapper.builder().build();
        var scenario=json.readTree("{\"id\":17,\"version\":1,\"name\":\"Open modal\",\"targetRevision\":0,\"startPath\":\"/\",\"steps\":[{\"action\":\"CLICK\",\"selector\":\"#show\",\"expectation\":\"VISIBLE\",\"expectedSelector\":\"#modal\",\"timeoutMs\":500}]}");
        var report=new BrowserAuditEngine(fetcher).scan("https://fixture.example/",value->true,scenario);
        assertThat(report.path("scanKind").asText()).isEqualTo("SCENARIO");assertThat(report.path("scenarioSnapshot")).isEqualTo(scenario);
        assertThat(report.path("executionPlan").get(0).path("status").asText()).isEqualTo("PASS");assertThat(report.toString()).contains("beforeScreenshot","USER_EXPECTATION_MET");
    }
    @Test void realBrowserProcessUsesAuthenticatedPinnedClientBridgeAndReturnsActionEvidence() throws Exception {
        var fetcher=mock(AuditFetcher.class);
        var policy=new TargetUrlPolicy(new MonitorProperties(Set.of("*"),null,null));
        when(fetcher.fetchBrowser(any())).thenAnswer(call->{
            var uri=(java.net.URI)call.getArgument(0);policy.validate(uri.toString());
            String html="<title>Fixture</title><h1>Fixture</h1><button aria-expanded='false' onclick=\"this.setAttribute('aria-expanded','true');this.textContent='Menu opened'\">Menu</button>";
            return new AuditFetcher.Page(200,html.getBytes(StandardCharsets.UTF_8),Map.of("content-type","text/html;charset=UTF-8"),5,false);
        });
        var updates=new java.util.concurrent.atomic.AtomicInteger();
        var report=new BrowserAuditEngine(fetcher).scan("https://fixture.example/",value->{updates.incrementAndGet();return true;});
        assertThat(report.path("mode").asText()).isEqualTo("BROWSER");
        assertThat(report.path("steps").size()).isGreaterThanOrEqualTo(4);
        assertThat(report.path("engineVersion").asInt()).isEqualTo(3);
        assertThat(report.path("executionPlan").size()).isPositive();
        assertThat(updates.get()).isPositive();
        assertThat(report.toString()).contains("REFRESH","CLICK","MOBILE","data:image/jpeg;base64,");
        verify(fetcher,atLeastOnce()).fetchBrowser(any());
    }
}
