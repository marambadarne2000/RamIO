package io.ramio.audit;

import com.sun.net.httpserver.HttpServer;
import java.net.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Browser has a dead outbound proxy; all permitted GET traffic passes the existing pinned-DNS client. */
@Component
public class BrowserAuditEngine {
    private final AuditFetcher fetcher;
    private final JsonMapper json=JsonMapper.builder().build();
    public BrowserAuditEngine(AuditFetcher fetcher){this.fetcher=fetcher;}
    public JsonNode scan(String url) throws Exception {
        return scan(url,value->true);
    }
    public JsonNode scan(String url,java.util.function.Predicate<JsonNode> progress) throws Exception {
        return scan(url,progress,null);
    }
    public JsonNode scan(String url,java.util.function.Predicate<JsonNode> progress,JsonNode scenario) throws Exception {
        return scan(url,progress,scenario,Map.of());
    }
    public JsonNode scan(String url,java.util.function.Predicate<JsonNode> progress,JsonNode scenario,Map<String,String> secrets) throws Exception {
        Path root=BrowserRuntime.root(System.getenv("RAMIO_APP_ROOT"));
        String runtime=BrowserRuntime.node(root,System.getProperty("os.name"),System.getenv("RAMIO_NODE_EXECUTABLE"));
        Files.createDirectories(root.resolve(".tools"));
        String token=UUID.randomUUID().toString()+UUID.randomUUID();
        var server=HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),0),8);
        var handlers=Executors.newFixedThreadPool(4,Thread.ofVirtual().factory());server.setExecutor(handlers);
        var requests=new AtomicInteger();var bytes=new AtomicLong();var cookies=new CookieManager(null,CookiePolicy.ACCEPT_ORIGINAL_SERVER);
        boolean test=scenario!=null&&"TEST_ENVIRONMENT".equals(scenario.path("profile").path("mode").asText());
        server.createContext("/fetch",exchange->{
            byte[] output;int status=200;
            try {
                if(!exchange.getRequestMethod().equals("POST") || !java.security.MessageDigest.isEqual(("Bearer "+token).getBytes(StandardCharsets.UTF_8),exchange.getRequestHeaders().getFirst("Authorization")==null?new byte[0]:exchange.getRequestHeaders().getFirst("Authorization").getBytes(StandardCharsets.UTF_8))) {
                    exchange.sendResponseHeaders(403,-1);exchange.close();return;
                }
                byte[] body=exchange.getRequestBody().readNBytes(131073);
                if(body.length>131072 || requests.incrementAndGet()>2000 || bytes.get()>201326592)throw new IllegalStateException("BUDGET");
                var payload=json.readTree(body);String target=payload.path("url").asText(),method=payload.path("method").asText("GET");
                if(!TestEnvironmentPolicy.allows(url,target,method,scenario==null?json.readTree("{}"):scenario))throw new IllegalArgumentException("Request not authorized by test profile");
                var incoming=new HashMap<String,String>();
                if(test&&TestEnvironmentPolicy.sameOrigin(URI.create(url),URI.create(target))){for(String name:List.of("accept","content-type","origin","referer","x-csrf-token","x-xsrf-token","authorization")){String value=payload.path("headers").path(name).asText("");if(!value.isEmpty())incoming.put(name,value);}}
                var page=test&&TestEnvironmentPolicy.sameOrigin(URI.create(url),URI.create(target))?fetcher.fetchBrowserRequest(URI.create(target),method,Base64.getDecoder().decode(payload.path("body").asText("")),incoming,cookies):fetcher.fetchBrowser(URI.create(target));
                if(page.truncated())throw new IllegalStateException("RESOURCE_TOO_LARGE");
                if(bytes.addAndGet(page.body().length)>201326592) throw new IllegalStateException("RESPONSE_BUDGET");
                var headers=new HashMap<String,String>();
                for(String name:List.of("content-type","content-encoding","location","content-security-policy","access-control-allow-origin","access-control-allow-credentials","x-content-type-options","referrer-policy","set-cookie")) {
                    if(page.headers().containsKey(name)) headers.put(name,page.headers().get(name));
                }
                output=json.writeValueAsBytes(Map.of("status",page.status(),"headers",headers,"body",Base64.getEncoder().encodeToString(page.body())));
            }catch(Exception exception){status=422;output="{\"error\":\"BLOCKED_OR_UNAVAILABLE\"}".getBytes(StandardCharsets.UTF_8);}
            try {exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(status,output.length);exchange.getResponseBody().write(output);}finally{exchange.close();}
        });
        server.createContext("/progress",exchange->{
            try {
                String authorization=exchange.getRequestHeaders().getFirst("Authorization");
                if(!exchange.getRequestMethod().equals("POST")||authorization==null||!java.security.MessageDigest.isEqual(("Bearer "+token).getBytes(StandardCharsets.UTF_8),authorization.getBytes(StandardCharsets.UTF_8))){exchange.sendResponseHeaders(403,-1);return;}
                byte[] payload=exchange.getRequestBody().readNBytes(16385);
                if(payload.length>16384){exchange.sendResponseHeaders(413,-1);return;}
                boolean active=progress.test(json.readTree(payload));exchange.sendResponseHeaders(active?204:409,-1);
            }catch(Exception failure){exchange.sendResponseHeaders(503,-1);}finally{exchange.close();}
        });
        Path output=null;
        Path errors=null;
        Process process=null;
        try {
            output=Files.createTempFile(root.resolve(".tools"),"browser-audit-",".json");
            errors=Files.createTempFile(root.resolve(".tools"),"browser-audit-",".log");
            server.start();
            process=new ProcessBuilder(runtime,"scripts/browser-audit-worker.mjs").directory(root.resolve("frontend").toFile()).redirectOutput(output.toFile()).redirectError(errors.toFile()).start();
            var config=new HashMap<String,Object>(Map.of("url",url,"bridge","http://127.0.0.1:"+server.getAddress().getPort()+"/fetch","progress","http://127.0.0.1:"+server.getAddress().getPort()+"/progress","token",token));if(scenario!=null)config.put("scenario",scenario);if(test)config.put("secrets",secrets);
            try(var input=process.getOutputStream()){input.write(json.writeValueAsBytes(config));}
            if(!process.waitFor(scenario==null?930:270,TimeUnit.SECONDS))throw new TimeoutException("Browser scan exceeded its budget");
            if(process.exitValue()!=0 || Files.size(output)>33554432)throw new IllegalStateException("Browser engine failed");
            return json.readTree(Files.readString(output));
        }finally{
            if(process!=null && process.isAlive()){
                process.descendants().forEach(child->child.destroyForcibly());process.destroyForcibly();
                try { process.waitFor(3,TimeUnit.SECONDS); } catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            }
            server.stop(0);handlers.shutdownNow();
            if(output!=null)Files.deleteIfExists(output);
            if(errors!=null)Files.deleteIfExists(errors);
        }
    }
}
