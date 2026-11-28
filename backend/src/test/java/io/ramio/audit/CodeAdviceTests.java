package io.ramio.audit;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;
class CodeAdviceTests {
 private final JsonMapper json=JsonMapper.builder().build();
 private final List<ReviewController.SourceFile> files=List.of(new ReviewController.SourceFile("Home.ts","const x=1;\n"));
 private tools.jackson.databind.JsonNode original(){return json.readTree("{\"summary\":{\"errors\":1,\"warnings\":0},\"findings\":[{\"severity\":\"ERROR\",\"rule\":\"SYNTAX\"}],\"codeExecuted\":false,\"wholeSystemVerified\":false}");}
 private tools.jackson.databind.JsonNode finding(String file,int line,int column){return json.valueToTree(Map.of("file",file,"line",line,"column",column,"detail","Review this expression","fix","Use the corrected expression"));}
 @Test void mergedCountsMatchVisibleFindingsAndOriginalEvidenceIsUnchanged(){var original=original();var advice=json.createObjectNode();advice.put("summary","Proposed review");advice.putArray("findings").add(finding("Home.ts",1,1));var merged=CodeAdvice.merge(original,advice,files,"OLLAMA");assertThat(merged.path("summary").path("errors").asInt()).isEqualTo(1);assertThat(merged.path("summary").path("warnings").asInt()).isEqualTo(1);assertThat(merged.path("aiFindingsAccepted").asInt()).isEqualTo(1);assertThat(merged.path("codeExecuted").asBoolean()).isFalse();assertThat(merged.path("wholeSystemVerified").asBoolean()).isFalse();assertThat(original.path("findings").size()).isEqualTo(1);}
 @Test void unknownFilesInvalidLocationsEmptyAdviceAndDuplicatesAreRejected(){var advice=json.createObjectNode();var findings=advice.putArray("findings");findings.add(finding("Other.ts",1,1)).add(finding("Home.ts",3,1)).add(finding("Home.ts",1,12)).add(finding("Home.ts",1,0));var empty=(tools.jackson.databind.node.ObjectNode)finding("Home.ts",1,1);empty.put("fix"," ");findings.add(empty);findings.add(finding("Home.ts",1,1)).add(finding("Home.ts",1,1));var merged=CodeAdvice.merge(original(),advice,files,"OLLAMA");assertThat(merged.path("aiFindingsRejected").asInt()).isEqualTo(6);assertThat(merged.path("aiFindingsAccepted").asInt()).isEqualTo(1);assertThat(merged.path("findings").size()).isEqualTo(2);}
 @Test void malformedFindingsCannotAppearAsLocatedDefects(){var merged=CodeAdvice.merge(original(),json.readTree("{\"findings\":{\"fake\":{}}}"),files,"OLLAMA");assertThat(merged.path("aiFindingsRejected").asInt()).isEqualTo(1);assertThat(merged.path("findings").size()).isEqualTo(1);}
 @Test void codeSchemaIsParseableAndBoundsModelFindings(){assertThat(ReviewSchemas.forData(Map.of()).path("properties").path("findings").path("maxItems").asInt()).isEqualTo(5);}
}
