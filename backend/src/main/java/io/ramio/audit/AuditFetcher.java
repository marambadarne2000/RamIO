package io.ramio.audit;

import io.ramio.check.TargetUrlPolicy;
import java.net.URI;
import java.time.Duration;
import java.util.Map;
import java.util.HashMap;
import java.util.concurrent.*;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.io.ModalCloseable;
import org.springframework.stereotype.Component;

@Component
public class AuditFetcher {
    public record Page(int status, byte[] body, Map<String,String> headers, long elapsedMs, boolean truncated) {}
    private final CloseableHttpClient client;
    private final TargetUrlPolicy policy;
    private final ExecutorService executor;
    public AuditFetcher(CloseableHttpClient monitorHttpClient, TargetUrlPolicy policy, ExecutorService monitorExecutor) {
        this.client = monitorHttpClient; this.policy = policy; this.executor = monitorExecutor;
    }
    public Page fetch(URI uri, boolean readHtml) throws Exception {
        return fetch(uri,readHtml,false);
    }
    public Page fetchBrowser(URI uri) throws Exception { return fetch(uri,false,true); }
    public Page fetchBrowserRequest(URI uri,String method,byte[] body,Map<String,String> incoming,java.net.CookieManager cookies) throws Exception {
        URI safe=policy.validate(uri.toString());
        if(body.length>65536)throw new IllegalArgumentException("Request body budget exceeded");
        var request=new org.apache.hc.client5.http.classic.methods.HttpUriRequestBase(method,safe);
        incoming.forEach((key,value)->{if(java.util.Set.of("accept","content-type","origin","referer","x-csrf-token","x-xsrf-token","authorization").contains(key.toLowerCase(java.util.Locale.ROOT))&&value.length()<=8192&&!value.contains("\r")&&!value.contains("\n"))request.setHeader(key,value);});
        cookies.get(safe,Map.of()).forEach((key,values)->request.setHeader(key,String.join("; ",values)));
        if(!method.equals("GET"))request.setEntity(new org.apache.hc.core5.http.io.entity.ByteArrayEntity(body,org.apache.hc.core5.http.ContentType.APPLICATION_OCTET_STREAM));
        long start=System.nanoTime();Future<Page> pending=executor.submit(()->{
            var response=client.executeOpen(null,request,null);
            try{
                var headers=new HashMap<String,String>();var cookieValues=new java.util.ArrayList<String>();
                for(var header:response.getHeaders()){if(header.getName().equalsIgnoreCase("set-cookie"))cookieValues.add(header.getValue());else headers.put(header.getName().toLowerCase(java.util.Locale.ROOT),header.getValue());}
                if(!cookieValues.isEmpty()){cookies.put(safe,Map.of("Set-Cookie",cookieValues));headers.put("set-cookie",String.join("\n",cookieValues));}
                byte[] bytes=response.getEntity()==null?new byte[0]:response.getEntity().getContent().readNBytes(2097153);boolean truncated=bytes.length>2097152;
                if(truncated)bytes=java.util.Arrays.copyOf(bytes,2097152);
                return new Page(response.getCode(),bytes,Map.copyOf(headers),Duration.ofNanos(System.nanoTime()-start).toMillis(),truncated);
            }finally{request.cancel();if(response instanceof ModalCloseable closeable)closeable.close(CloseMode.IMMEDIATE);else response.close();}
        });
        try{return pending.get(6,TimeUnit.SECONDS);}finally{request.cancel();pending.cancel(true);}
    }
    private Page fetch(URI uri,boolean readHtml,boolean browser) throws Exception {
        URI safe = policy.validate(uri.toString());
        var request = new HttpGet(safe);
        request.setHeader("Accept", readHtml ? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" : "*/*");
        long start = System.nanoTime();
        Future<Page> pending = executor.submit(() -> {
            var response = client.executeOpen(null, request, null);
            try {
                var headers = new HashMap<String,String>();
                for (var header : response.getHeaders()) headers.put(header.getName().toLowerCase(java.util.Locale.ROOT), header.getValue());
                byte[] bytes = new byte[0];
                boolean truncated = false;
                String type = headers.getOrDefault("content-type", "").toLowerCase(java.util.Locale.ROOT);
                if (response.getEntity() != null && (browser || (readHtml && response.getCode() >= 200 && response.getCode() < 300
                        && (type.contains("text/html") || type.contains("application/xhtml+xml"))))) {
                    int limit=browser?2097152:524288;
                    bytes = response.getEntity().getContent().readNBytes(limit+1);
                    truncated = bytes.length > limit;
                    if (truncated) bytes = java.util.Arrays.copyOf(bytes,limit);
                }
                return new Page(response.getCode(), bytes, Map.copyOf(headers), Duration.ofNanos(System.nanoTime()-start).toMillis(), truncated);
            } finally {
                request.cancel();
                if (response instanceof ModalCloseable closeable) closeable.close(CloseMode.IMMEDIATE); else response.close();
            }
        });
        try { return pending.get(6, TimeUnit.SECONDS); }
        finally { request.cancel(); pending.cancel(true); }
    }
}
