package io.ramio.audit;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class AuditScannerTests {
    private final AuditFetcher fetcher=mock(AuditFetcher.class);
    private final AuditScanner scanner=new AuditScanner(fetcher);
    private AuditFetcher.Page html(String html) { return new AuditFetcher.Page(200,html.getBytes(StandardCharsets.UTF_8),Map.of("content-type","text/html; charset=UTF-8"),20,false); }

    @Test void findsBrokenResourcesMissingTitlesAndLabelsAndReportsExactLocationsAndDenominator() throws Exception {
        when(fetcher.fetch(any(),anyBoolean())).thenAnswer(call->{
            String url=call.getArgument(0).toString();
            if(url.endsWith("missing.png"))return new AuditFetcher.Page(404,new byte[0],Map.of(),5,false);
            return html("<html lang='en'><head><meta name='viewport'><title></title></head><body><h1>Test</h1><img src='/missing.png'><input id='email'><form><input aria-label='Name'></form><a href='/page'>Page</a><a href='https://outside.com'>External</a></body></html>");
        });
        var report=scanner.scan("https://example.com/");
        assertThat(report.failed()).isGreaterThanOrEqualTo(4);
        assertThat(report.findings()).anyMatch(f->f.rule().equals("HTTP")&&f.outcome().equals("FAIL")&&f.page().endsWith("missing.png")&&f.location().contains("img"));
        assertThat(report.findings()).anyMatch(f->f.rule().equals("INPUT_LABEL")&&f.outcome().equals("FAIL")&&f.location().contains("email"));
        assertThat(report.findings()).anyMatch(f->f.rule().equals("FORMS")&&f.outcome().equals("SKIP"));
        assertThat(report.findings()).anyMatch(f->f.rule().equals("EXTERNAL")&&f.outcome().equals("SKIP"));
        assertThat(report.errorPercent()).isEqualTo(Math.round(report.failed()*10000.0/(report.passed()+report.failed()))/100.0);
        verify(fetcher,never()).fetch(eq(URI.create("https://outside.com")),anyBoolean());
    }
    @Test void networkFailureIsInconclusiveInsteadOfHealthyOrAStructuralFailure() throws Exception {
        when(fetcher.fetch(any(),anyBoolean())).thenThrow(new java.net.UnknownHostException());
        var report=scanner.scan("https://example.com/");
        assertThat(report.errorPercent()).isNull();assertThat(report.failed()).isZero();assertThat(report.warnings()).isEqualTo(1);assertThat(report.pagesScanned()).isZero();
    }
    @Test void respectsHtmlBaseUrlWithoutEscapingSameOriginScope() throws Exception {
        when(fetcher.fetch(any(),anyBoolean())).thenReturn(html("<base href='/assets/'><title>OK</title><img alt='' src='logo.png'>"));
        scanner.scan("https://example.com/start");
        verify(fetcher).fetch(eq(URI.create("https://example.com/assets/logo.png")),eq(false));
        reset(fetcher);
        when(fetcher.fetch(any(),anyBoolean())).thenReturn(html("<base href='http://127.0.0.1/'><a href='admin'>Admin</a>"));
        var report=scanner.scan("https://example.com/start");
        assertThat(report.targetsChecked()).isEqualTo(1);
        assertThat(report.findings()).anyMatch(f->f.rule().equals("EXTERNAL")&&f.outcome().equals("SKIP"));
    }
    @Test void truncatedHtmlDoesNotProduceFalseMissingElements() throws Exception {
        when(fetcher.fetch(any(),anyBoolean())).thenReturn(new AuditFetcher.Page(200,"<html>".getBytes(),Map.of("content-type","text/html"),5,true));
        var report=scanner.scan("https://example.com/");
        assertThat(report.limited()).isTrue();assertThat(report.findings()).noneMatch(f->f.rule().equals("TITLE"));
    }
    @Test void redirectCyclesAreBoundedAndExternalRedirectsAreNotFetched() throws Exception {
        when(fetcher.fetch(any(),anyBoolean())).thenReturn(new AuditFetcher.Page(302,new byte[0],Map.of("location","/"),5,false));
        assertThat(scanner.scan("https://example.com/").targetsChecked()).isEqualTo(1);
        reset(fetcher);
        when(fetcher.fetch(any(),anyBoolean())).thenReturn(new AuditFetcher.Page(302,new byte[0],Map.of("location","http://127.0.0.1/admin"),5,false));
        var report=scanner.scan("https://example.com/");
        assertThat(report.targetsChecked()).isEqualTo(1);assertThat(report.skipped()).isEqualTo(1);
    }
    @Test void scanIsBoundedAndNeverSubmitsFormsOrVisitsActionLinks() throws Exception {
        StringBuilder html=new StringBuilder("<title>OK</title><a href='/delete'>Delete</a><form action='/send'></form>");
        for(int i=0;i<200;i++)html.append("<a href='/page").append(i).append("'>Link</a><img alt='' src='/image").append(i).append(".png'>");
        when(fetcher.fetch(any(),anyBoolean())).thenReturn(html(html.toString()));
        var report=scanner.scan("https://example.com/");
        assertThat(report.pagesScanned()).isLessThanOrEqualTo(6);assertThat(report.targetsChecked()).isLessThanOrEqualTo(30);assertThat(report.limited()).isTrue();
        verify(fetcher,never()).fetch(eq(URI.create("https://example.com/delete")),anyBoolean());
        verify(fetcher,never()).fetch(eq(URI.create("https://example.com/send")),anyBoolean());
    }
}
