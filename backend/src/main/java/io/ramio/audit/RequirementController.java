package io.ramio.audit;
import jakarta.validation.Valid;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/websites/{websiteId}/requirements")
public class RequirementController {
 private final RequirementService service;
 public RequirementController(RequirementService service){this.service=service;}
 @GetMapping public Map<String,Object> list(@PathVariable long websiteId){return service.overview(websiteId);}
 @PostMapping public ResponseEntity<Map<String,Object>> create(@PathVariable long websiteId,@Valid @RequestBody RequirementService.Input input){return ResponseEntity.status(201).body(service.save(websiteId,null,input));}
 @PatchMapping("/{id}") public Map<String,Object> update(@PathVariable long websiteId,@PathVariable long id,@Valid @RequestBody RequirementService.Input input){return service.save(websiteId,id,input);}
 @DeleteMapping("/{id}") public ResponseEntity<Void> delete(@PathVariable long websiteId,@PathVariable long id,@RequestParam long version){service.delete(websiteId,id,version);return ResponseEntity.noContent().build();}
}
