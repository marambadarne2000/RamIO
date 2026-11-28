package io.ramio.audit;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
@Component
public class SourceReviewEngine {
 private final JsonMapper json=JsonMapper.builder().build();
 public JsonNode analyze(Object input)throws Exception{
  Path root=BrowserRuntime.root(System.getenv("RAMIO_APP_ROOT"));Files.createDirectories(root.resolve(".tools"));Path output=Files.createTempFile(root.resolve(".tools"),"source-review-",".json"),errors=Files.createTempFile(root.resolve(".tools"),"source-review-",".log");Process process=null;
  try{process=new ProcessBuilder(BrowserRuntime.node(root,System.getProperty("os.name"),System.getenv("RAMIO_NODE_EXECUTABLE")),"--max-old-space-size=256","scripts/analyze-source.mjs").directory(root.resolve("frontend").toFile()).redirectOutput(output.toFile()).redirectError(errors.toFile()).start();try(var stream=process.getOutputStream()){stream.write(json.writeValueAsBytes(input));}if(!process.waitFor(20,TimeUnit.SECONDS)||process.exitValue()!=0||Files.size(output)>1048576)throw new IllegalStateException("Source analyzer did not complete");return json.readTree(Files.readString(output));}
  finally{if(process!=null&&process.isAlive()){process.descendants().forEach(child->child.destroyForcibly());process.destroyForcibly();}Files.deleteIfExists(output);Files.deleteIfExists(errors);}
 }
}
