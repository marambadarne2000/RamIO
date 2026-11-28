package io.ramio.audit;
import java.net.URI;
import java.util.Locale;
import tools.jackson.databind.JsonNode;
/** Independent bridge-side authorization. Browser-side checks are not an authorization boundary. */
public final class TestEnvironmentPolicy {
 private TestEnvironmentPolicy(){}
 static boolean sameOrigin(URI a,URI b){return a.getScheme()!=null&&b.getScheme()!=null&&a.getHost()!=null&&b.getHost()!=null&&a.getScheme().equalsIgnoreCase(b.getScheme())&&a.getHost().equalsIgnoreCase(b.getHost())&&port(a)==port(b);}
 private static int port(URI uri){return uri.getPort()>=0?uri.getPort():"https".equalsIgnoreCase(uri.getScheme())?443:80;}
 static boolean allows(String root,String target,String method,JsonNode scenario){
  try{URI origin=URI.create(root),uri=URI.create(target);if(!"TEST_ENVIRONMENT".equals(scenario.path("profile").path("mode").asText()))return method.equals("GET");
   if(!method.equals(method.toUpperCase(Locale.ROOT)))return false;
   if(method.equals("GET"))return true;
   if(!sameOrigin(origin,uri))return false;
   for(var rule:scenario.path("profile").path("writes"))if(rule.path("method").asText().equals(method)&&rule.path("path").asText().equals(uri.getRawPath()))return true;
   return false;
  }catch(IllegalArgumentException invalid){return false;}
 }
}
