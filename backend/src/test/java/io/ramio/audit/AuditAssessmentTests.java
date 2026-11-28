package io.ramio.audit;

import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;

class AuditAssessmentTests {
    @Test void anHttpLabelWithoutResponseEvidenceIsNotEnoughToProveDefect(){
        var result=assessment(Map.of("findings",List.of(finding("HTTP","document","Response could not be inspected"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();
    }
    @Test void aSkippedActionMentioningHttp500IsNotAProvenFailure(){
        var skipped=new HashMap<>(finding("HTTP","document","HTTP 500"));skipped.put("outcome","SKIP");
        assertThat(assessment(Map.of("findings",List.of(skipped))).path("summary").path("DEFECT").asInt()).isZero();
    }
    @Test void httpMentionsInConsoleOrCustomerTextAreNotResponseEvidence(){
        for(String detail:List.of("Example text HTTP 500", "AUTH_REQUIRED was mentioned by the customer", "AUTH_REQUIRED", "SCENARIO_ACCESS_BLOCKED", "HTTP 401", "HTTP 403")){
            var result=assessment(Map.of("findings",List.of(finding("BROWSER_CONSOLE","console",detail))));
            assertThat(result.path("summary").path("DEFECT").asInt()).isZero();
            assertThat(result.path("summary").path("AUTH_REQUIRED").asInt()).isZero();
            assertThat(result.path("summary").path("ACCESS_LIMITED").asInt()).isZero();
        }
    }
    @Test void timeoutTextContainingHttpCodeIsAnInconclusiveScanNotAServerDefect(){
        var result=assessment(Map.of("findings",List.of(finding("BROWSER_STEP","click","INCONCLUSIVE: waiting for text HTTP 500"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();
        assertThat(result.path("summary").path("SCANNER_ERROR").asInt()).isEqualTo(1);
    }
    @Test void unfinishedRequestsAndEmptyDocumentsRemainCoverageGaps(){
        for(String detail:List.of("EXPECTATION_MET_WITH_PENDING_REQUESTS","EMPTY_DOCUMENT — visible page content was not established")){
            var p=new HashMap<>(plan("pending",1,"#open","VISIBLE",detail));p.put("status","WARN");
            var s=new HashMap<>(step(1,detail));s.put("outcome","WARN");
            var result=assessment(Map.of("executionPlan",List.of(p),"steps",List.of(s)));
            assertThat(result.path("planVerdicts").path("pending").asText()).isEqualTo("NOT_CHECKED");
            assertThat(result.path("scopeStatus").asText()).isEqualTo("PARTIAL");
        }
    }
    @Test void mismatchedStepCannotProvePlanFailure(){
        for(var mismatch:List.of(Map.of("planId","another-plan"),Map.of("selector","#another-control"))){
            var s=new HashMap<String,Object>(step(1,"ARIA_STATE_DID_NOT_CHANGE"));s.putAll(mismatch);
            var result=assessment(Map.of("executionPlan",List.of(plan("correct-plan",1,"#menu","ARIA_TOGGLE","ARIA_STATE_DID_NOT_CHANGE")),"steps",List.of(s)));
            assertThat(result.path("planVerdicts").path("correct-plan").asText()).isEqualTo("SCANNER_ERROR");
            assertThat(result.path("summary").path("DEFECT").asInt()).isZero();
        }
    }
    @Test void structuredNavigationStatusRemainsUsableWithoutHttpText(){
        var s=new HashMap<String,Object>(step(1,"Navigation response received"));s.put("httpStatus",500);
        assertThat(assessment(Map.of("steps",List.of(s))).path("summary").path("DEFECT").asInt()).isEqualTo(1);
    }
    @Test void satisfiedExpectationWithRuntimeErrorsIsWarningRatherThanCleanPassOrInventedFailure(){
        var observedStep=Map.of("index",1,"outcome","WARN","detail","EXPECTATION_MET_WITH_DIAGNOSTICS","assertionOutcome","PASS");
        var observedPlan=new HashMap<String,Object>(plan("p1",1,"#open","ARIA_TOGGLE","EXPECTATION_MET_WITH_DIAGNOSTICS"));observedPlan.put("status","WARN");
        var result=assessment(Map.of("steps",List.of(observedStep),"executionPlan",List.of(observedPlan),"findings",List.of(finding("HTTP","fetch","HTTP 500"))));
        assertThat(result.path("planVerdicts").path("p1").asText()).isEqualTo("WARNING");
        assertThat(result.path("summary").path("PASS").asInt()).isZero();
        assertThat(result.path("summary").path("DEFECT").asInt()).isEqualTo(1);
    }
    final JsonMapper json=JsonMapper.builder().build();
    JsonNode node(Object value){return json.readTree(json.writeValueAsString(value));}
    Map<String,Object> finding(String rule,String location,String detail){return Map.of("outcome","FAIL","rule",rule,"page","https://fixture.example/page","location",location,"detail",detail);}
    JsonNode assessment(Object value){return node(AuditAssessment.build(node(value)));}
    Map<String,Object> step(int index,String detail){return Map.of("index",index,"action","CLICK","target","Menu","afterUrl","https://fixture.example/page","outcome","FAIL","detail",detail);}
    Map<String,Object> plan(String id,int index,String selector,String expected,String observed){return Map.of("id",id,"stepIndex",index,"kind","CLICK","page","https://fixture.example/page","selector",selector,"expected",expected,"observed",observed,"status","FAIL");}
    @Test void loginAndAccessLimitsAreNotWebsiteDefects(){
        for(var sample:Map.of("401","AUTH_REQUIRED","403","ACCESS_LIMITED","429","ACCESS_LIMITED").entrySet()){
            var result=assessment(Map.of("findings",List.of(finding("HTTP","document","HTTP "+sample.getKey()))));
            assertThat(result.path("summary").path("DEFECT").asInt()).isZero();
            assertThat(result.path("summary").path(sample.getValue()).asInt()).isEqualTo(1);
        }
    }
    @Test void qualityWarningsAreNotFunctionalDefects(){
        var result=assessment(Map.of("findings",List.of(finding("INPUT_LABEL","#email","No explicit label"),finding("IMAGE_ALT","img#logo","Missing alt"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();assertThat(result.path("summary").path("WARNING").asInt()).isEqualTo(2);
    }
    @Test void oneMissingAnchorAcrossRowsIsOneWarningWithAllEvidence(){
        var plans=List.of(plan("one",1,"#row1","NAVIGATION_TARGET: https://fixture.example/page#edit","ANCHOR_TARGET_MISSING"),plan("two",2,"#row2","NAVIGATION_TARGET: https://fixture.example/page#edit","ANCHOR_TARGET_MISSING"));
        var result=assessment(Map.of("executionPlan",plans,"steps",List.of(step(1,"ANCHOR_TARGET_MISSING"),step(2,"ANCHOR_TARGET_MISSING")),"findings",List.of(finding("BROWSER_INTERACTION","#row1","NAVIGATION_TARGET: https://fixture.example/page#edit; observed: ANCHOR_TARGET_MISSING"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();assertThat(result.path("summary").path("WARNING").asInt()).isEqualTo(1);
        assertThat(result.path("issues").get(0).path("stepIndexes").size()).isEqualTo(2);assertThat(result.path("issues").get(0).path("locations").size()).isEqualTo(2);
    }
    @Test void aProvenAriaFailureIsNotCountedAgainAsItsRawFindingAndStep(){
        var result=assessment(Map.of("executionPlan",List.of(plan("one",1,"#menu","ARIA_TOGGLE","ARIA_STATE_DID_NOT_CHANGE")),"steps",List.of(step(1,"ARIA_STATE_DID_NOT_CHANGE")),"findings",List.of(finding("BROWSER_INTERACTION","#menu","ARIA_TOGGLE; observed: ARIA_STATE_DID_NOT_CHANGE"),finding("BROWSER_STEP","CLICK :: Menu","ARIA_STATE_DID_NOT_CHANGE"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isEqualTo(1);assertThat(result.path("issues").size()).isEqualTo(1);
    }
    @Test void aPlannedFailureWithoutMatchingExecutedFailureIsNotProof(){
        var result=assessment(Map.of("executionPlan",List.of(plan("one",1,"#menu","ARIA_TOGGLE","ARIA_STATE_DID_NOT_CHANGE")),"steps",List.of(),"findings",List.of()));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();assertThat(result.path("summary").path("NOT_CHECKED").asInt()).isEqualTo(1);
    }
    @Test void repeatedEnvironmentErrorsAreGroupedAndDoNotRaiseDefectCount(){
        var values=new ArrayList<Map<String,Object>>();for(int n=0;n<200;n++)values.add(finding("BROWSER_CONSOLE","https://cdn.example/resource?nonce="+n,"Failed to load resource: net::ERR_FAILED"));
        var result=assessment(Map.of("findings",values));assertThat(result.path("summary").path("DEFECT").asInt()).isZero();assertThat(result.path("summary").path("SCANNER_ERROR").asInt()).isEqualTo(1);
        assertThat(result.path("issues").get(0).path("occurrences").asInt()).isEqualTo(200);
    }
    @Test void passingInputAndUnavailableTestsHaveSeparateCounters(){
        var passed=new HashMap<>(plan("pass",1,"#email","DECLARED_INPUT_CONSTRAINTS","CONFIRMED"));passed.put("status","PASS");
        var skipped=new HashMap<>(plan("skip",2,"#private","OBSERVABLE_UI_EFFECT",""));skipped.put("status","SKIP");skipped.put("reason","AUTH_REQUIRED");
        var passStep=new HashMap<>(step(1,"CONFIRMED"));passStep.put("outcome","PASS");
        var result=assessment(Map.of("executionPlan",List.of(passed,skipped),"steps",List.of(passStep),"findings",List.of()));
        assertThat(result.path("summary").path("PASS").asInt()).isEqualTo(1);assertThat(result.path("summary").path("AUTH_REQUIRED").asInt()).isEqualTo(1);assertThat(result.path("summary").path("NOT_CHECKED").asInt()).isEqualTo(1);
        assertThat(result.path("scopeStatus").asText()).isEqualTo("PARTIAL");assertThat(result.path("siteHealthVerified").asBoolean()).isFalse();
    }
    @Test void presentationPreservesTheOriginalMeasurements(){
        var raw=node(Map.of("failed",44,"findings",List.of(finding("HTTP","document","HTTP 401"))));String before=raw.toString();
        var view=AuditAssessment.present(raw);assertThat(raw.toString()).isEqualTo(before);assertThat(raw.has("assessment")).isFalse();assertThat(view.path("failed").asInt()).isEqualTo(44);assertThat(view.path("assessment").path("summary").path("DEFECT").asInt()).isZero();
    }
    @Test void realHttpFailureRemainsADefect(){assertThat(assessment(Map.of("findings",List.of(finding("HTTP","img#logo","HTTP 404")))).path("summary").path("DEFECT").asInt()).isEqualTo(1);}
    @Test void aPassWithoutExecutionIsNotInvented(){var p=new HashMap<>(plan("one",1,"#menu","ARIA_TOGGLE","CONFIRMED"));p.put("status","PASS");var result=assessment(Map.of("executionPlan",List.of(p),"findings",List.of()));assertThat(result.path("summary").path("PASS").asInt()).isZero();}
    @Test void documentHttpAndItsFailedNavigationAreOneDefect(){var result=assessment(Map.of("steps",List.of(step(1,"HTTP 500")),"findings",List.of(finding("HTTP","document","HTTP 500"))));assertThat(result.path("summary").path("DEFECT").asInt()).isEqualTo(1);}
    @Test void mobileObservationAndItsStepAreOneWarning(){
        var p=new HashMap<>(plan("mobile",1,"viewport 390px","NO_HORIZONTAL_OVERFLOW","MOBILE_HORIZONTAL_OVERFLOW"));p.put("kind","MOBILE");p.put("status","WARN");
        var s=new HashMap<>(step(1,"MOBILE_HORIZONTAL_OVERFLOW"));s.put("outcome","WARN");
        var result=assessment(Map.of("executionPlan",List.of(p),"steps",List.of(s),"findings",List.of(finding("BROWSER_LAYOUT","390px","Horizontal overflow observed"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();assertThat(result.path("summary").path("WARNING").asInt()).isEqualTo(1);
    }
    @Test void declaredScenarioFailureIsProvenButDoesNotCascade(){
        var p=new HashMap<>(plan("case-1",1,"#show","USER_ASSERTION: VISIBLE #modal","USER_EXPECTATION_NOT_MET"));p.put("kind","SCENARIO");
        var next=new HashMap<String,Object>(p);next.put("id","case-2");next.put("stepIndex",null);next.put("status","SKIP");next.put("observed","");next.put("reason","PREVIOUS_STEP_NOT_PASSED");
        var result=assessment(Map.of("scanKind","SCENARIO","executionPlan",List.of(p,next),"steps",List.of(step(1,"USER_EXPECTATION_NOT_MET")),"findings",List.of()));
        assertThat(result.path("summary").path("DEFECT").asInt()).isEqualTo(1);assertThat(result.path("summary").path("NOT_CHECKED").asInt()).isEqualTo(1);
    }
    @Test void scenarioHttpErrorDoesNotOverrideTheDeclaredFunctionalContract(){
        var result=assessment(Map.of("scanKind","SCENARIO","findings",List.of(finding("HTTP","fetch","HTTP 404"))));
        assertThat(result.path("summary").path("DEFECT").asInt()).isZero();assertThat(result.path("summary").path("WARNING").asInt()).isEqualTo(1);
    }
}
