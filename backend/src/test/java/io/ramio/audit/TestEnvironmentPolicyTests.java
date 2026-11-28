package io.ramio.audit;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;
class TestEnvironmentPolicyTests {
 final JsonMapper json=JsonMapper.builder().build();
 final tools.jackson.databind.JsonNode profile=json.readTree("{\"profile\":{\"mode\":\"TEST_ENVIRONMENT\",\"writes\":[{\"method\":\"POST\",\"path\":\"/login\"}]}}");
 @Test void bridgeRequiresExactWriteMethodPathAndOrigin(){assertThat(TestEnvironmentPolicy.allows("https://fixture.example/","https://fixture.example/login","POST",profile)).isTrue();for(String target:java.util.List.of("https://fixture.example/login/","https://fixture.example/delete","https://fixture.example.evil/login","http://fixture.example/login","https://other.example/login"))assertThat(TestEnvironmentPolicy.allows("https://fixture.example/",target,"POST",profile)).isFalse();assertThat(TestEnvironmentPolicy.allows("https://fixture.example/","https://fixture.example/login","DELETE",profile)).isFalse();}
 @Test void readOnlyProfileNeverAllowsWrites(){assertThat(TestEnvironmentPolicy.allows("https://fixture.example/","https://fixture.example/login","POST",json.readTree("{}"))).isFalse();assertThat(TestEnvironmentPolicy.allows("https://fixture.example/","https://public.example/script.js","GET",profile)).isTrue();}
 @Test void modelSettingsNeverReturnCredentialsAndOnlyKnownProvidersAreAllowed(){var engine=new AiReviewEngine();engine.configure(new AiReviewEngine.Settings("OPENAI","chosen-model","private-test-api-key"));assertThat(engine.status().toString()).doesNotContain("private-test-api-key");assertThat(engine.status().get("configured")).isEqualTo(true);assertThatThrownBy(()->engine.configure(new AiReviewEngine.Settings("http://127.0.0.1/internal","model","key"))).isInstanceOf(io.ramio.website.WebsiteProblemException.class);engine.clear();assertThat(engine.status().get("configured")).isEqualTo(false);}
}
