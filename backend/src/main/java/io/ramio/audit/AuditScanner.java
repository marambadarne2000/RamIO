package io.ramio.audit;

import java.net.URI;
import java.io.ByteArrayInputStream;
import java.time.Instant;
import java.util.*;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Component;

@Component
public class AuditScanner {
    public record Finding(String outcome, String rule, String page, String location, String detail) {}
    public record Report(String url, Instant finishedAt, int pagesScanned, int targetsChecked, int passed, int failed,
                         int warnings, int skipped, Double errorPercent, boolean limited, List<Finding> findings) {}
    private record Target(URI uri, String source, String kind) {}
    private final AuditFetcher fetcher;
    public AuditScanner(AuditFetcher fetcher) { this.fetcher = fetcher; }
    public Report scan(String url) {
        URI root = URI.create(url);
        var queue = new ArrayDeque<Target>(); queue.add(new Target(root, url, "PAGE"));
        var seen = new HashSet<String>();
        var findings = new ArrayList<Finding>();
        int pages = 0, targets = 0; boolean limited = false;
        long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(90);
        while (!queue.isEmpty()) {
            if (targets >= 30 || System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(6) >= deadline || Thread.currentThread().isInterrupted()) { limited = true; break; }
            Target target = queue.removeFirst();
            if (!seen.add(target.uri.toString())) continue;
            if (target.kind.equals("PAGE") && pages >= 6) { limited = true; continue; }
            targets++;
            try {
                var response = fetcher.fetch(target.uri, target.kind.equals("PAGE"));
                String page = target.uri.toString();
                add(findings, response.status() >= 200 && response.status() < 300 ? "PASS" : response.status() >= 300 && response.status() < 400 ? "WARN" : "FAIL", "HTTP", page, target.source, "HTTP " + response.status());
                if (response.status() >= 300 && response.status() < 400) {
                    // Follow only explicitly validated, same-origin redirects, with visited-set/budget protection.
                    enqueue(queue, root, target.uri, response.headers().get("location"), target.kind, findings, "Location");
                }
                if (!target.kind.equals("PAGE") || response.status() < 200 || response.status() >= 300) continue;
                pages++;
                if (response.body().length == 0) { add(findings,"SKIP","HTML",page,"document","Non-HTML or empty response"); continue; }
                if (response.truncated()) { limited = true; add(findings,"WARN","LIMIT",page,"document","HTML exceeds 512 KiB; structural checks skipped"); continue; }
                String charset = null;
                var match = java.util.regex.Pattern.compile("(?i)charset=\"?([a-zA-Z0-9_-]+)").matcher(response.headers().getOrDefault("content-type", ""));
                if (match.find()) charset = match.group(1);
                Document doc;
                try { doc = Jsoup.parse(new ByteArrayInputStream(response.body()), charset, page); }
                catch (java.nio.charset.UnsupportedCharsetException exception) { doc = Jsoup.parse(new ByteArrayInputStream(response.body()), null, page); }
                add(findings, doc.title().isBlank() ? "FAIL" : "PASS", "TITLE",page,"head > title",doc.title().substring(0, Math.min(200,doc.title().length())));
                add(findings, doc.select("h1").stream().noneMatch(e -> !e.text().isBlank()) ? "WARN" : "PASS", "H1",page,"h1",Integer.toString(doc.select("h1").size()));
                add(findings, doc.select("meta[name=viewport]").stream().noneMatch(e -> !e.attr("content").isBlank()) ? "WARN" : "PASS", "VIEWPORT",page,"meta[name=viewport]","");
                add(findings, doc.select("html[lang]").stream().anyMatch(e -> !e.attr("lang").isBlank()) ? "PASS" : "WARN", "LANG",page,"html[lang]","");
                add(findings, doc.select("meta[name=description]").stream().anyMatch(e -> !e.attr("content").isBlank()) ? "PASS" : "WARN", "DESCRIPTION",page,"meta[name=description]","");
                add(findings, response.elapsedMs() <= 3000 ? "PASS" : "WARN", "SPEED",page,"document",response.elapsedMs()+" ms (includes HTML transfer)");
                for (String header : List.of("content-security-policy","x-content-type-options","referrer-policy")) {
                    add(findings,response.headers().getOrDefault(header, "").isBlank()?"WARN":"PASS","SECURITY_HEADER",page,header,"Presence check only; not a vulnerability assessment");
                }
                if (target.uri.getScheme().equals("https")) add(findings,response.headers().getOrDefault("strict-transport-security", "").isBlank()?"WARN":"PASS","SECURITY_HEADER",page,"strict-transport-security","Presence check only");
                for (Element image : doc.select("img")) {
                    add(findings,image.hasAttr("alt") ? "PASS" : "FAIL","IMAGE_ALT",page,image.cssSelector(),image.attr("src"));
                }
                for (Element input : doc.select("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]),select,textarea")) {
                    boolean named = !input.attr("aria-label").isBlank() || validLabelledBy(doc,input) || (!input.attr("title").isBlank()) || (input.closest("label") != null && !input.closest("label").text().isBlank()) || doc.select("label[for]").stream().anyMatch(label -> !input.id().isEmpty() && label.attr("for").equals(input.id()) && !label.text().isBlank());
                    add(findings,named?"PASS":"FAIL","INPUT_LABEL",page,input.cssSelector(),"");
                }
                if (!doc.select("form").isEmpty()) add(findings,"SKIP","FORMS",page,"form","Forms were not submitted; functional scenarios required");
                if (!doc.select("script,[onclick]").isEmpty()) add(findings,"SKIP","JAVASCRIPT",page,"script / onclick","Dynamic behavior and browser console were not tested");
                // Never execute scripts or submit forms; inspect declarative URLs only.
                for (Element link : doc.select("a[href]")) enqueue(queue,root,target.uri,resolvedAttribute(link,"href"),"PAGE",findings,link.cssSelector());
                for (Element resource : doc.select("img[src],script[src],link[rel=stylesheet][href]")) enqueue(queue,root,target.uri,resolvedAttribute(resource,resource.hasAttr("src")?"src":"href"),"RESOURCE",findings,resource.cssSelector());
            } catch (Exception exception) {
                String reason = exception instanceof java.util.concurrent.TimeoutException ? "TIMEOUT" : exception instanceof io.ramio.check.InvalidTargetException ? "BLOCKED_TARGET" : "NETWORK_OR_TLS";
                add(findings,"WARN","UNAVAILABLE",target.uri.toString(),target.source,reason);
            }
        }
        limited |= findings.size() >= 1500;
        int pass=count(findings,"PASS"), fail=count(findings,"FAIL"), warn=count(findings,"WARN"), skip=count(findings,"SKIP");
        return new Report(url,Instant.now(),pages,targets,pass,fail,warn,skip,pass+fail==0?null:Math.round(fail*10000.0/(pass+fail))/100.0,limited,List.copyOf(findings));
    }
    private static boolean validLabelledBy(Document doc,Element input) {
        String value=input.attr("aria-labelledby").trim();
        return !value.isEmpty() && Arrays.stream(value.split("\\s+")).allMatch(id -> doc.getElementById(id)!=null && !doc.getElementById(id).text().isBlank());
    }
    private static String resolvedAttribute(Element element,String attribute) {
        String absolute=element.absUrl(attribute);
        return absolute.isEmpty()?element.attr(attribute):absolute;
    }
    private static int count(List<Finding> list,String outcome) { return (int)list.stream().filter(f->f.outcome.equals(outcome)).count(); }
    private static void add(List<Finding> list,String outcome,String rule,String page,String location,String detail) {
        if(list.size()<1500) list.add(new Finding(outcome,rule,page,location.substring(0,Math.min(location.length(),300)),detail.substring(0,Math.min(detail.length(),500))));
    }
    private static void enqueue(Deque<Target> queue,URI root,URI source,String raw,String kind,List<Finding> findings,String location) {
        if(raw==null || raw.isBlank() || raw.startsWith("#")) return;
        try {
            URI resolved=source.resolve(raw);
            if(!List.of("http","https").contains(resolved.getScheme())) return;
            String clean=resolved.toString().split("#",2)[0]; URI target=URI.create(clean);
            if(kind.equals("RESOURCE") && root.getScheme().equals("https") && target.getScheme().equals("http")) add(findings,"FAIL","MIXED_CONTENT",source.toString(),location,clean);
            boolean same=root.getScheme().equalsIgnoreCase(target.getScheme()) && root.getHost().equalsIgnoreCase(target.getHost()) && root.getPort()==target.getPort();
            if(!same || target.getRawUserInfo()!=null) { add(findings,"SKIP","EXTERNAL",source.toString(),location,clean); return; }
            if(target.getPath().toLowerCase(Locale.ROOT).matches(".*(?:logout|signout|delete|remove|checkout|payment|add-to-cart).*")) { add(findings,"SKIP","ACTION",source.toString(),location,clean); return; }
            if(kind.equals("PAGE") && queue.stream().filter(t -> t.kind.equals("PAGE")).count() >= 6) { add(findings,"SKIP","LIMIT",source.toString(),location,clean); return; }
            if(queue.size()<100) queue.addLast(new Target(target,source+" :: "+location,kind));
            else add(findings,"SKIP","LIMIT",source.toString(),location,clean);
        } catch(Exception ignored) { add(findings,"FAIL","INVALID_LINK",source.toString(),location,raw); }
    }
}
