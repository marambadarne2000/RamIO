package io.ramio.audit;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.web.bind.annotation.*;
@RestController
public class ReviewController {
 public record SourceFile(@NotBlank @Size(max=180) String name,@NotNull @Size(max=200000) String content){}
 public record CodeInput(@NotEmpty @Size(max=20) List<@NotNull @Valid SourceFile> files,@NotNull @PositiveOrZero Long targetRevision,Boolean ai,Boolean consent){}
 public record RequirementsInput(@NotBlank @Size(max=10000) String text,@NotBlank @Size(max=1000) String taskPath,@NotNull @PositiveOrZero Long targetRevision,boolean consent){}
 private final ReviewService reviews;private final AiReviewEngine ai;private final DraftImportService drafts;
 public ReviewController(ReviewService reviews,AiReviewEngine ai,DraftImportService drafts){this.reviews=reviews;this.ai=ai;this.drafts=drafts;}
 @GetMapping("/api/ai/status") public Map<String,Object> status(){return ai.status();}
 @PostMapping("/api/ai/session") public Map<String,Object> configure(@Valid @RequestBody AiReviewEngine.Settings settings){ai.configure(settings);return ai.status();}
 @DeleteMapping("/api/ai/session") public org.springframework.http.ResponseEntity<Void> clear(){ai.clear();return org.springframework.http.ResponseEntity.noContent().build();}
 @PostMapping("/api/websites/{websiteId}/reviews/code") public Map<String,Object> code(@PathVariable long websiteId,@Valid @RequestBody CodeInput input){
  long bytes=0;var names=new HashSet<String>();for(var file:input.files()){if(!names.add(file.name())||file.name().startsWith("/")||file.name().contains("\\")||Arrays.asList(file.name().split("/")).contains("..")||file.name().chars().anyMatch(c->c<32)||file.name().contains(":"))throw io.ramio.website.WebsiteProblemException.invalid("Supply unique relative source file names.");int size=file.content().getBytes(StandardCharsets.UTF_8).length;if(size>200000)throw io.ramio.website.WebsiteProblemException.invalid("Source file exceeds 200 KB.");bytes+=size;}
  if(bytes>1000000||Boolean.TRUE.equals(input.ai())&&bytes>200000)throw io.ramio.website.WebsiteProblemException.invalid("Source upload exceeds the analysis budget.");return reviews.analyze(websiteId,"CODE",input,input.targetRevision(),Boolean.TRUE.equals(input.consent()));
 }
 @PostMapping("/api/websites/{websiteId}/reviews/requirements") public Map<String,Object> requirements(@PathVariable long websiteId,@Valid @RequestBody RequirementsInput input){ScenarioService.path(input.taskPath());return reviews.analyze(websiteId,"REQUIREMENTS",input,input.targetRevision(),input.consent());}
 @GetMapping("/api/websites/{websiteId}/reviews") public List<Map<String,Object>> history(@PathVariable long websiteId){return reviews.history(websiteId);}
 @GetMapping("/api/websites/{websiteId}/reviews/{id}") public Map<String,Object> report(@PathVariable long websiteId,@PathVariable long id){return reviews.report(websiteId,id);}
 public record ImportInput(tools.jackson.databind.JsonNode draft){}
 @PostMapping("/api/websites/{websiteId}/reviews/{id}/criteria/{index}/import") public Map<String,Object> importDraft(@PathVariable long websiteId,@PathVariable long id,@PathVariable int index,@RequestBody(required=false) ImportInput input){return drafts.save(websiteId,id,index,input==null?null:input.draft());}
}
