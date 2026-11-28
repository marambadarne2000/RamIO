package io.ramio.audit;
import jakarta.validation.Valid;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/websites/{websiteId}/scenarios")
public class ScenarioController {
    private final ScenarioService scenarios;private final AuditService audits;
    public ScenarioController(ScenarioService scenarios,AuditService audits){this.scenarios=scenarios;this.audits=audits;}
    @GetMapping public List<Map<String,Object>> list(@PathVariable long websiteId){return scenarios.list(websiteId);}
    @GetMapping("/context") public Map<String,Object> context(@PathVariable long websiteId){return scenarios.context(websiteId);}
    @PostMapping public ResponseEntity<Map<String,Object>> create(@PathVariable long websiteId,@RequestBody @Valid ScenarioService.Input input){return ResponseEntity.status(201).body(scenarios.save(websiteId,null,input));}
    @PatchMapping("/{id}") public Map<String,Object> update(@PathVariable long websiteId,@PathVariable long id,@RequestBody @Valid ScenarioService.Input input){return scenarios.save(websiteId,id,input);}
    @DeleteMapping("/{id}") public ResponseEntity<Void> delete(@PathVariable long websiteId,@PathVariable long id,@RequestParam long version){scenarios.delete(websiteId,id,version);return ResponseEntity.noContent().build();}
    public record RunInput(boolean authorized,Map<String,String> secrets) {}
    @PostMapping("/{id}/run") public ResponseEntity<Map<String,Object>> run(@PathVariable long websiteId,@PathVariable long id,@RequestParam long version,@RequestBody(required=false) RunInput input){
        var snapshot=scenarios.snapshot(websiteId,id,version);var secrets=input==null||input.secrets()==null?Map.<String,String>of():input.secrets();
        if("TEST_ENVIRONMENT".equals(snapshot.profile().mode())&&(input==null||!input.authorized()))throw io.ramio.website.WebsiteProblemException.invalid("Explicit test-environment authorization is required for this run.");
        if(secrets.size()>20||secrets.entrySet().stream().anyMatch(e->e.getKey()==null||!e.getKey().matches("[A-Za-z][A-Za-z0-9_]{0,39}")||e.getValue()==null||e.getValue().isEmpty()||e.getValue().length()>1000))throw io.ramio.website.WebsiteProblemException.invalid("Invalid ephemeral test variables.");
        if(!"TEST_ENVIRONMENT".equals(snapshot.profile().mode())&&!secrets.isEmpty())throw io.ramio.website.WebsiteProblemException.invalid("Credentials need a test environment profile.");
        if("TEST_ENVIRONMENT".equals(snapshot.profile().mode()))for(var step:snapshot.steps()){var references=java.util.regex.Pattern.compile("\\{\\{([A-Za-z][A-Za-z0-9_]*)\\}\\}").matcher(Objects.toString(step.value(),"")+Objects.toString(step.expected(),""));while(references.find())if(!secrets.containsKey(references.group(1)))throw io.ramio.website.WebsiteProblemException.invalid("Supply all ephemeral test variables before running.");}
        return ResponseEntity.accepted().body(audits.startBrowserScenario(websiteId,snapshot,secrets));
    }
}
