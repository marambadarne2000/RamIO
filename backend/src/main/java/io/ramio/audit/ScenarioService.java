package io.ramio.audit;

import io.ramio.website.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import tools.jackson.databind.json.JsonMapper;

@Service
public class ScenarioService {
    public record WriteRule(String method,String path) {}
    public record TestProfile(String mode,List<WriteRule> writes) {}
    public static TestProfile profile(TestProfile value){
        if(value==null||"READ_ONLY".equals(value.mode()))return new TestProfile("READ_ONLY",List.of());
        if(!"TEST_ENVIRONMENT".equals(value.mode())||value.writes()==null||value.writes().size()>20)throw WebsiteProblemException.invalid("Invalid test environment profile.");
        var rules=new ArrayList<WriteRule>();
        for(var rule:value.writes()){
            if(rule==null||!Set.of("POST","PUT","PATCH","DELETE").contains(rule.method()))throw WebsiteProblemException.invalid("Unsupported write method.");
            String route=path(rule.path());if(route.length()>1000||route.contains("?")||route.contains("#"))throw WebsiteProblemException.invalid("Write permissions need an exact path without query or fragment.");
            rules.add(new WriteRule(rule.method(),route));
        }
        return new TestProfile("TEST_ENVIRONMENT",List.copyOf(rules));
    }
    public enum Action { CLICK,FILL,ASSERT }
    public enum Expectation { VISIBLE,HIDDEN,TEXT,VALUE,URL,EXPANDED,COLLAPSED,CHECKED,UNCHECKED }
    public record Step(@NotNull Action action,@Size(max=300) String selector,@Size(max=200) String value,
                       @NotNull Expectation expectation,@Size(max=300) String expectedSelector,@Size(max=500) String expected,
                       @Min(500) @Max(10000) Integer timeoutMs) {}
    public record Input(@NotBlank @Size(max=80) String name,@NotBlank @Size(max=1000) String startPath,
                        @NotEmpty @Size(max=10) List<@NotNull @Valid Step> steps,@Positive Long version,@NotNull @PositiveOrZero Long targetRevision,TestProfile profile) {
        public Input(String name,String startPath,List<Step> steps,Long version,Long targetRevision){this(name,startPath,steps,version,targetRevision,null);}
    }
    public record Data(String startPath,List<Step> steps,TestProfile profile) {}
    public record Snapshot(long id,String name,long version,long targetRevision,String startPath,List<Step> steps,List<Map<String,Object>> requirements,TestProfile profile) {public Snapshot {steps=List.copyOf(steps);requirements=List.copyOf(requirements);profile=ScenarioService.profile(profile);}}
    private final JdbcTemplate jdbc;private final WebsiteManagementService websites;private final WebsiteCatalogLock lock;private final RequirementService requirements;
    private final JsonMapper json=JsonMapper.builder().build();
    public ScenarioService(JdbcTemplate jdbc,WebsiteManagementService websites,WebsiteCatalogLock lock,RequirementService requirements){this.jdbc=jdbc;this.websites=websites;this.lock=lock;this.requirements=requirements;}
    private static String clean(String value){return value==null?"":value.trim();}
    static String path(String value){
        String path=clean(value);
        try{URI uri=URI.create(path);if(!path.startsWith("/")||path.startsWith("//")||path.contains("\\")||uri.isAbsolute()||uri.getRawAuthority()!=null||path.chars().anyMatch(Character::isISOControl))throw new IllegalArgumentException();}
        catch(IllegalArgumentException error){throw WebsiteProblemException.invalid("Scenario paths must be relative to the saved website origin.");}
        return path;
    }
    Data validate(Input input){
        var executionProfile=profile(input.profile());
        var steps=new ArrayList<Step>();
        for(Step step:input.steps()){
            if(step.action()!=Action.ASSERT&&clean(step.selector()).isEmpty())throw WebsiteProblemException.invalid("An action needs a target selector.");
            if(step.expectation()!=Expectation.URL&&clean(step.expectedSelector()).isEmpty())throw WebsiteProblemException.invalid("An expectation needs a target selector.");
            if(Set.of(Expectation.TEXT,Expectation.VALUE,Expectation.URL).contains(step.expectation())&&step.expected()==null)throw WebsiteProblemException.invalid("The expected value is required.");
            if(step.expectation()==Expectation.TEXT&&step.expected().isBlank())throw WebsiteProblemException.invalid("Expected text must not be empty.");
            if(step.action()==Action.FILL&&step.value()==null)throw WebsiteProblemException.invalid("A fill action requires a value.");
            if(executionProfile.mode().equals("TEST_ENVIRONMENT")&&step.action()==Action.FILL&&!step.value().matches("\\{\\{[A-Za-z][A-Za-z0-9_]{0,39}\\}\\}"))throw WebsiteProblemException.invalid("Test-environment fill values must use ephemeral variables such as {{username}}.");
            String expected=step.expectation()==Expectation.URL?path(step.expected()):step.expected();
            steps.add(new Step(step.action(),step.action()==Action.ASSERT?"":clean(step.selector()),step.action()==Action.FILL?step.value():null,step.expectation(),step.expectation()==Expectation.URL?"":clean(step.expectedSelector()),Set.of(Expectation.TEXT,Expectation.VALUE,Expectation.URL).contains(step.expectation())?expected:null,step.timeoutMs()==null?3000:step.timeoutMs()));
        }
        return new Data(path(input.startPath()),List.copyOf(steps),executionProfile);
    }
    private Map<String,Object> view(long websiteId,long scenarioId,long currentRevision){
        var rows=jdbc.query("SELECT id,name,version,target_revision,definition,created_at,updated_at FROM website_scenarios WHERE website_id=? AND id=?",(rs,row)->{
            Data definition=json.readValue(rs.getString("definition"),Data.class);Map<String,Object> value=new LinkedHashMap<>();
            value.put("id",rs.getLong("id"));value.put("name",rs.getString("name"));value.put("version",rs.getLong("version"));value.put("targetRevision",rs.getLong("target_revision"));value.put("stale",rs.getLong("target_revision")!=currentRevision);value.put("startPath",definition.startPath());value.put("steps",definition.steps());value.put("profile",profile(definition.profile()));value.put("createdAt",rs.getTimestamp("created_at").toInstant());value.put("updatedAt",rs.getTimestamp("updated_at").toInstant());return value;
        },websiteId,scenarioId);
        if(rows.isEmpty())throw new WebsiteProblemException(HttpStatus.NOT_FOUND,"SCENARIO_NOT_FOUND","The scenario does not exist for this website.");return rows.getFirst();
    }
    @Transactional(readOnly=true,timeout=5,isolation=Isolation.REPEATABLE_READ)
    public List<Map<String,Object>> list(long websiteId){var target=websites.snapshot(websiteId);return jdbc.queryForList("SELECT id FROM website_scenarios WHERE website_id=? ORDER BY updated_at DESC,id DESC",Long.class,websiteId).stream().map(id->view(websiteId,id,target.targetRevision())).toList();}
    @Transactional(readOnly=true,timeout=5)
    public Map<String,Object> context(long websiteId){var target=websites.snapshot(websiteId);return Map.of("websiteUrl",target.url(),"targetRevision",target.targetRevision(),"maxSteps",10,"maxScenarios",20);}
    @Transactional(timeout=5)
    public Map<String,Object> save(long websiteId,Long id,Input input){
        Data data=validate(input);lock.acquire();var target=websites.snapshot(websiteId);
        if(input.targetRevision()==null||input.targetRevision()!=target.targetRevision())throw WebsiteProblemException.conflict("SCENARIO_TARGET_CHANGED","Reload and review the current website URL before saving.");
        if(id==null&&jdbc.queryForObject("SELECT count(*) FROM website_scenarios WHERE website_id=?",Integer.class,websiteId)>=20)throw WebsiteProblemException.conflict("SCENARIO_LIMIT","At most 20 scenarios can be saved per website.");
        if(id!=null)view(websiteId,id,target.targetRevision());
        if(jdbc.queryForObject("SELECT count(*) FROM website_scenarios WHERE website_id=? AND lower(name)=lower(?) AND (?::bigint IS NULL OR id<>?)",Integer.class,websiteId,input.name().trim(),id,id)>0)throw WebsiteProblemException.conflict("SCENARIO_NAME_EXISTS","The scenario name is already in use.");
        if(id==null)id=jdbc.queryForObject("INSERT INTO website_scenarios(website_id,target_revision,name,definition) VALUES (?,?,?,?) RETURNING id",Long.class,websiteId,target.targetRevision(),input.name().trim(),json.writeValueAsString(data));
        else{
            if(input.version()==null||jdbc.update("UPDATE website_scenarios SET name=?,definition=?,target_revision=?,version=version+1,updated_at=now() WHERE website_id=? AND id=? AND version=?",input.name().trim(),json.writeValueAsString(data),target.targetRevision(),websiteId,id,input.version())!=1)throw WebsiteProblemException.conflict("SCENARIO_CHANGED","Reload and review the current scenario before saving.");
        }
        return view(websiteId,id,target.targetRevision());
    }
    @Transactional(timeout=5)
    public void delete(long websiteId,long id,long version){if(version<1)throw WebsiteProblemException.invalid("A positive scenario version is required.");lock.acquire();websites.get(websiteId);view(websiteId,id,websites.snapshot(websiteId).targetRevision());if(jdbc.update("DELETE FROM website_scenarios WHERE website_id=? AND id=? AND version=?",websiteId,id,version)!=1)throw WebsiteProblemException.conflict("SCENARIO_CHANGED","The scenario changed before deletion.");}
    @Transactional(readOnly=true,timeout=5,isolation=Isolation.REPEATABLE_READ)
    public Snapshot snapshot(long websiteId,long id,long version){
        if(version<1)throw WebsiteProblemException.invalid("A positive scenario version is required.");
        var target=websites.snapshot(websiteId);var value=view(websiteId,id,target.targetRevision());
        if(Boolean.TRUE.equals(value.get("stale")))throw WebsiteProblemException.conflict("SCENARIO_STALE","The website URL changed; review and save this scenario again.");
        if(((Number)value.get("version")).longValue()!=version)throw WebsiteProblemException.conflict("SCENARIO_CHANGED","The scenario changed; reload it before running.");
        var data=json.readValue(jdbc.queryForObject("SELECT definition FROM website_scenarios WHERE website_id=? AND id=?",String.class,websiteId,id),Data.class);
        return new Snapshot(id,(String)value.get("name"),version,target.targetRevision(),data.startPath(),data.steps(),requirements.snapshot(websiteId,id,version,target.targetRevision()),data.profile());
    }
}
