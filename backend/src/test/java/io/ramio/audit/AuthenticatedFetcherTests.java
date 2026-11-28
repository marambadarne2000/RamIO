package io.ramio.audit;
import io.ramio.check.*;
import java.net.*;import java.nio.charset.StandardCharsets;import java.util.*;import java.util.concurrent.*;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.classic.methods.HttpUriRequestBase;
import org.apache.hc.core5.http.message.BasicClassicHttpResponse;
import org.apache.hc.core5.http.io.entity.StringEntity;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;import static org.mockito.ArgumentMatchers.*;import static org.assertj.core.api.Assertions.*;
class AuthenticatedFetcherTests {
 @Test void pinnedFetcherSendsDeclaredBodyAndIsolatesCookiesPerRun()throws Exception{
  var client=mock(CloseableHttpClient.class);var executor=Executors.newVirtualThreadPerTaskExecutor();
  try{var cookies=new CookieManager(null,CookiePolicy.ACCEPT_ORIGINAL_SERVER);var calls=new java.util.concurrent.atomic.AtomicInteger();
   when(client.executeOpen(isNull(),any(),isNull())).thenAnswer(call->{var request=(HttpUriRequestBase)call.getArgument(1);var response=new BasicClassicHttpResponse(200);response.setEntity(new StringEntity("<h1>Ready</h1>"));if(calls.getAndIncrement()==0){assertThat(request.getMethod()).isEqualTo("POST");assertThat(new String(request.getEntity().getContent().readAllBytes(),StandardCharsets.UTF_8)).isEqualTo("user=fixture");assertThat(request.getFirstHeader("content-type").getValue()).isEqualTo("application/x-www-form-urlencoded");assertThat(request.getFirstHeader("X-Not-Allowed")).isNull();response.addHeader("Set-Cookie","session=fixture-cookie; Secure; HttpOnly; Path=/");}else{assertThat(request.getFirstHeader("Cookie").getValue()).contains("session=fixture-cookie");}return response;});
   var fetcher=new AuditFetcher(client,new TargetUrlPolicy(new MonitorProperties(Set.of("*"),null,null)),executor);
   var first=fetcher.fetchBrowserRequest(URI.create("https://fixture.example/login"),"POST","user=fixture".getBytes(StandardCharsets.UTF_8),Map.of("content-type","application/x-www-form-urlencoded","X-Not-Allowed","blocked"),cookies);assertThat(first.headers().get("set-cookie")).contains("session=fixture-cookie");fetcher.fetchBrowserRequest(URI.create("https://fixture.example/dashboard"),"GET",new byte[0],Map.of(),cookies);assertThat(new CookieManager().getCookieStore().getCookies()).isEmpty();
  }finally{executor.shutdownNow();}
 }
}
