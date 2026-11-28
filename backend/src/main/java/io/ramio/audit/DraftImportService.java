package io.ramio.audit;
import io.ramio.website.*;
import jakarta.validation.Validator;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
@Service
public class DraftImportService {
 private final ReviewService reviews;private final ScenarioService scenarios;private final RequirementService requirements;private final WebsiteCatalogLock lock;private final WebsiteManagementService websites;private final JdbcTemplate jdbc;private final Validator validator;private final JsonMapper json=JsonMapper.builder().build();
 public DraftImportService(ReviewService reviews,ScenarioService scenarios,RequirementService requirements,WebsiteCatalogLock lock,WebsiteManagementService websites,JdbcTemplate jdbc,Validator validator){this.reviews=reviews;this.scenarios=scenarios;this.requirements=requirements;this.lock=lock;this.websites=websites;this.jdbc=jdbc;this.validator=validator;}
 @Transactional(timeout=5)
 public Map<String,Object> save(long website,long review,int index,JsonNode override){
  lock.acquire();var saved=reviews.report(website,review);var report=(JsonNode)saved.get("report");
  if(!"REQUIREMENTS".equals(saved.get("kind"))||index<0||index>=report.path("criteria").size())throw WebsiteProblemException.invalid("Select an existing requirement draft.");
  var existing=((JsonNode)saved.get("imports")).path(String.valueOf(index));if(existing.isObject())return json.readValue(existing.toString(),Map.class);
  long revision=((Number)saved.get("targetRevision")).longValue();if(websites.snapshot(website).targetRevision()!=revision)throw WebsiteProblemException.conflict("REVIEW_TARGET_CHANGED","Analyze the new website target before importing.");
  JsonNode draft=override==null||override.isNull()?report.path("criteria").get(index):override;
  try{
   if(!draft.path("steps").isArray()||draft.path("steps").isEmpty()||draft.path("steps").size()>10)throw new IllegalArgumentException();
   var steps=new ArrayList<ScenarioService.Step>();for(var value:draft.path("steps"))steps.add(json.readValue(value.toString(),ScenarioService.Step.class));
   String title=draft.path("title").asText(),description=draft.path("description").asText(),path=draft.path("pagePath").asText();
   var scenarioInput=new ScenarioService.Input(title.substring(0,Math.min(80,title.length())),path,steps,null,revision);
   var requirementInput=new RequirementService.Input(title,description,path,1L,1L,java.util.stream.IntStream.rangeClosed(1,steps.size()).boxed().toList(),null,revision);
   if(!validator.validate(scenarioInput).isEmpty()||!validator.validate(requirementInput).isEmpty())throw new IllegalArgumentException();
   var scenario=scenarios.save(website,null,scenarioInput);long scenarioId=((Number)scenario.get("id")).longValue();
   var requirement=requirements.save(website,null,new RequirementService.Input(title,description,path,scenarioId,1L,requirementInput.stepNumbers(),null,revision));
   Map<String,Object> result=Map.of("scenarioId",scenarioId,"requirementId",requirement.get("id"),"reviewId",review,"criterion",index);
   jdbc.update("UPDATE website_reviews SET imports=jsonb_set(imports::jsonb,ARRAY[?],?::jsonb)::text WHERE website_id=? AND id=?",String.valueOf(index),json.writeValueAsString(result),website,review);return result;
  }catch(WebsiteProblemException known){throw known;}catch(Exception invalid){throw WebsiteProblemException.invalid("Review the proposed title, path and explicit test steps before importing.");}
 }
}
