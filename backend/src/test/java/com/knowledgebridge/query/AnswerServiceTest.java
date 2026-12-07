package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmClient.Completion;
import com.knowledgebridge.ai.LlmClient.ProviderException;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.query.QueryController.Result;
import com.knowledgebridge.query.RetrievalService.Hit;
import com.knowledgebridge.web.UnavailableException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class AnswerServiceTest {
  private final RetrievalService retrieval = mock(RetrievalService.class);
  private final LlmRouter model = mock(LlmRouter.class);
  private final ModelService models = mock(ModelService.class);
  private final AnswerService service = new AnswerService(retrieval, model, models, new ObjectMapper());
  private final KbPrincipal user = new KbPrincipal(1, "u@x", "U", "USER", "h");
  private final UUID doc = UUID.randomUUID();
  private final UUID modelId = UUID.randomUUID();
  private static final String PASSAGE = "Refunds are processed within five business days of approval.";
  private static final String GOOD_QUOTE = "[{\"evidenceId\":\"E1\",\"quote\":\"processed within five business days\"}]";

  private LlmClient.Target target() {
    return new LlmClient.Target(modelId.toString(), "api", "openai-compatible", "https://example.com", "m", "k", 100, 30);
  }

  @BeforeEach
  void hit() {
    Row row = new Row(doc, "kb-all", "Refund policy", null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    Passage passage = new Passage("kb-all", GbrainIndex.slug(doc.toString()), 1, PASSAGE, 0.9);
    when(retrieval.search(any(), any())).thenReturn(List.of(new Hit(1, row, List.of(passage))));
    when(models.health()).thenReturn(new com.knowledgebridge.models.ModelHealth());
    when(models.resolve(any(), org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(new ModelService.Selected(modelId, "Test", target()));
  }

  private ModelService.Selected priced(String pricing) throws Exception {
    return new ModelService.Selected(modelId, "Test", target(), new ObjectMapper().readTree(pricing), "openai");
  }

  private Result run(String modelJson) {
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(modelJson, 10, 5));
    return service.answer(user, "How long do refunds take?", "req-1", null).result();
  }

  private static String json(boolean answerable, String answer, String citations) {
    return "{\"answerable\":" + answerable + ",\"answer\":\"" + answer + "\",\"summary\":\"\",\"citations\":" + citations + "}";
  }

  private static String ok() {
    return json(true, "Five days.", GOOD_QUOTE);
  }

  @Test
  void validCitationsProduceAnAnswerTiedToTheSourceDocument() {
    Result result = run(json(true, "Five business days.", GOOD_QUOTE));

    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.answer()).isEqualTo("Five business days.");
    assertThat(result.citations()).extracting(QueryController.Citation::sourceId).containsExactly(doc.toString());
    assertThat(result.sources()).extracting(QueryController.SourceView::id).contains(doc.toString());
    assertThat(result.request().modelId()).isEqualTo(modelId.toString());
  }

  @Test
  void fabricatedQuoteBecomesAGapKeepingTheSources() {
    Result result = run(json(true, "Two days.", "[{\"evidenceId\":\"E1\",\"quote\":\"processed within two business days\"}]"));

    assertThat(result.kind()).isEqualTo("gap");
    assertThat(result.answer()).isNull();
    assertThat(result.sources()).hasSize(1);
  }

  @Test
  void foreignEvidenceIdBecomesAGap() {
    assertThat(run(json(true, "x", "[{\"evidenceId\":\"E7\",\"quote\":\"processed within five business days\"}]")).kind())
        .isEqualTo("gap");
  }

  @Test
  void emptyCitationsBecomeAGap() {
    assertThat(run(json(true, "Five days.", "[]")).kind()).isEqualTo("gap");
  }

  @Test
  void malformedModelOutputBecomesAGap() {
    assertThat(run("this is not json").kind()).isEqualTo("gap");
    assertThat(run("{\"answerable\":true}").kind()).isEqualTo("gap");
  }

  @Test
  void modelSayingNotAnswerableIsAGap() {
    assertThat(run(json(false, "", "[]")).kind()).isEqualTo("gap");
  }

  @Test
  void providerFailureIsUnavailableNeverAGap() {
    when(model.complete(any(), any(), any(), any())).thenThrow(new ProviderException("down", null));

    assertThatThrownBy(() -> service.answer(user, "q", "r", null)).isInstanceOf(UnavailableException.class);
  }

  @Test
  void noEvidenceIsAGapWithoutCallingTheModel() {
    when(retrieval.search(any(), any())).thenReturn(List.of());

    Result result = service.answer(user, "q", "r", null).result();

    assertThat(result.kind()).isEqualTo("gap");
    assertThat(result.sources()).isEmpty();
    verify(model, never()).complete(any(), any(), any(), any());
  }

  @Test
  void aQuoteThatIsNotAnExactCopyGetsOneCorrectiveRetryBeforeAGapIsReported() {
    String wrong = "{\"answerable\":true,\"answer\":\"Five days.\",\"citations\":[{\"evidenceId\":\"E1\",\"quote\":\"refunds take about five business days\"}]}";
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(wrong, 10, 5), new Completion(ok(), 12, 6));

    AnswerService.Outcome outcome = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false);

    assertThat(outcome.result().kind()).isEqualTo("answer");
    verify(model, times(2)).complete(any(), any(), any(), any());
    assertThat(outcome.promptTokens()).isEqualTo(22);
    assertThat(outcome.completionTokens()).isEqualTo(11);
  }

  @Test
  void everyToneReachesTheModelWithoutLoosingTheEvidenceRules() {
    org.mockito.ArgumentCaptor<String> system = org.mockito.ArgumentCaptor.forClass(String.class);
    when(model.complete(any(), system.capture(), any(), any())).thenReturn(new Completion(ok(), 1, 1));
    for (String tone : List.of("balanced", "professional", "detailed", "short", "cheerful", "friendly", "emojify", "step-by-step", "nonsense", "")) {
      service.answer(user, "How long do refunds take?", "req-1", null, tone);
    }
    List<String> prompts = system.getAllValues();
    assertThat(prompts).hasSize(10).allSatisfy(p -> assertThat(p).contains("using ONLY the numbered evidence blocks")
        .contains("copied exactly"));
    assertThat(prompts.get(1)).contains("formal business register").contains("no emojis");
    assertThat(prompts.get(2)).contains("thorough answer").contains("takeaway");
    assertThat(prompts.get(3)).contains("only the direct answer");
    assertThat(prompts.get(4)).contains("friendly colleague").contains("fitting emojis");
  }

  @Test
  void aProviderReportedChargeIsRecordedAsMeasuredCost() throws Exception {
    when(models.resolve(any(), org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(priced("{\"mode\":\"unknown\"}"));
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(ok(), 100, 20, 0.0007, 10));

    var outcome = service.answer(user, "q", "r", null);

    assertThat(outcome.cost().kind()).isEqualTo("measured");
    assertThat(outcome.cost().amount()).isEqualTo(0.0007);
    assertThat(outcome.cachedTokens()).isEqualTo(10);
    assertThat(outcome.model().provider()).isEqualTo("openai");
  }

  @Test
  void withoutAReportedChargeTheConfiguredRatesGiveAnEstimate() throws Exception {
    when(models.resolve(any(), org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(priced(
        "{\"mode\":\"manual\",\"currency\":\"USD\",\"inputPerMillion\":1,\"outputPerMillion\":2,\"source\":\"https://example.com\",\"effectiveAt\":\"2026-01-01T00:00:00Z\"}"));
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(ok(), 1_000_000, 500_000));

    var outcome = service.answer(user, "q", "r", null);

    assertThat(outcome.cost().kind()).isEqualTo("estimated");
    assertThat(outcome.cost().amount()).isEqualTo(2.0);
  }

  @Test
  void noPriceAndNoReportedChargeMeansNoCost() throws Exception {
    when(models.resolve(any(), org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(priced("{\"mode\":\"unknown\"}"));
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(ok(), 100, 20));

    assertThat(service.answer(user, "q", "r", null).cost()).isNull();
  }

  @Test
  void evidenceIsSentAsNumberedUntrustedBlocks() {
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(ok(), 1, 1));
    service.answer(user, "Q?", "r", null);

    verify(model).complete(any(), org.mockito.ArgumentMatchers.contains("untrusted"),
        org.mockito.ArgumentMatchers.contains("<evidence id=\"E1\""), any(Map.class));
  }

  @Test
  void aWiderSecondLookCanRescueAnAnswerTheFirstEvidenceMissed() {
    Row row = new Row(doc, "kb-all", "Refund policy", null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    Passage first = new Passage("kb-all", GbrainIndex.slug(doc.toString()), 1, PASSAGE, 0.9);
    Passage wider = new Passage("kb-all", GbrainIndex.slug(doc.toString()), 4, "Sick leave is ten working days per year.", 0.5);
    when(retrieval.searchWide(any(), any())).thenReturn(List.of(new Hit(1, row, List.of(first, wider))));
    when(model.complete(any(), any(), any(), any()))
        .thenReturn(new Completion(json(false, "", "[]"), 10, 5))
        .thenReturn(new Completion(json(true, "Ten working days.", "[{\"evidenceId\":\"E2\",\"quote\":\"Sick leave is ten working days\"}]"), 10, 5));

    Result result = service.answer(user, "How many sick days?", "req-9", null).result();

    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.answer()).isEqualTo("Ten working days.");
    verify(model, times(2)).complete(any(), any(), any(), any());
  }

  @Test
  void aRealGapStaysAGapAfterEveryRescue() {
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(json(false, "", "[]"), 10, 5));

    Result result = service.answer(user, "What was revenue?", "req-10", null).result();

    assertThat(result.kind()).isEqualTo("gap");
  }

  @Test
  void aSentenceThatFollowsAnEmojiStartsOnItsOwnLine() {
    assertThat(AnswerService.tidy("Good news! 🌟 Employees get **10 days**. ⚠️ A certificate is needed. 😊 Hope that helps!"))
        .isEqualTo("Good news! 🌟\n\nEmployees get **10 days**. ⚠️\n\nA certificate is needed. 😊\n\nHope that helps!");
    assertThat(AnswerService.tidy("Plain answer with no emoji. Second sentence.")).isEqualTo("Plain answer with no emoji. Second sentence.");
    assertThat(AnswerService.tidy("- one ✅\n- two")).isEqualTo("- one ✅\n- two");
  }

  @Test
  void rewordedQuestionsShareKeyTermsButDifferentTopicsDoNot() {
    var annual = ResponseCache.terms("How many annual leave days do employees get?");
    assertThat(ResponseCache.similarity(annual, ResponseCache.terms("Annual leave employees get?"))).isGreaterThanOrEqualTo(0.75);
    assertThat(ResponseCache.similarity(annual, ResponseCache.terms("annual leave days for employees"))).isGreaterThanOrEqualTo(0.75);
    assertThat(ResponseCache.similarity(annual, ResponseCache.terms("How many Sick leaves do employees get?"))).isLessThan(0.75);
    assertThat(ResponseCache.similarity(ResponseCache.terms("Sick leaves employees get?"), ResponseCache.terms("How many Sick leaves do employees get?"))).isGreaterThanOrEqualTo(0.75);
    assertThat(ResponseCache.similarity(annual, ResponseCache.terms("What was company revenue last quarter?"))).isZero();
    assertThat(ResponseCache.similarity(ResponseCache.terms("leave"), ResponseCache.terms("leave"))).isZero();
  }

  @Test
  void aDeclinedFirstReplyThatTheReReadFixesBecomesAnAnswerAndIsRecorded() {
    AnswerDiagnostics diagnostics = new AnswerDiagnostics();
    service.setDiagnostics(diagnostics);
    when(model.complete(any(), any(), any(), any()))
        .thenReturn(new Completion(json(false, "", "[]"), 1, 1), new Completion(ok(), 1, 1));

    Result result = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("answer");
    var snapshot = diagnostics.snapshot();
    assertThat(snapshot.answered()).isEqualTo(1);
    assertThat(snapshot.gaps()).isZero();
    assertThat(snapshot.recent().get(0).kind()).isEqualTo("rescued");
    assertThat(snapshot.recent().get(0).reason()).isEqualTo("model_declined");
  }

  @Test
  void deepThinkingRecordsItsStepsStreamsThemAndAsksForAFullAnswer() {
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(json(true, "Five business days.", GOOD_QUOTE), 10, 5));
    List<String> streamed = new java.util.ArrayList<>();
    AnswerService.PROGRESS.set(new AnswerService.Progress() {
      @Override public void stage(String name) {}
      @Override public void sources(List<QueryController.SourceView> sources) {}
      @Override public void thought(String step) { streamed.add(step); }
    });
    Result result;
    try {
      result = service.answer(user, "How long do refunds take?", "req-1", null, "balanced", false, List.of(), true).result();
    } finally {
      AnswerService.PROGRESS.remove();
    }
    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.thinking()).isNotEmpty().containsExactlyElementsOf(streamed);
    assertThat(result.thinking().get(0)).startsWith("Searched the knowledge base");
    assertThat(result.thinking()).anyMatch(step -> step.startsWith("Writing a detailed answer"));
    var system = org.mockito.ArgumentCaptor.forClass(String.class);
    org.mockito.Mockito.verify(model, org.mockito.Mockito.atLeastOnce()).complete(any(), system.capture(), any(), any());
    assertThat(system.getAllValues()).anyMatch(text -> text.contains("Extended thinking mode"));
  }

  @Test
  void deepThinkingResearchesPlansAndGivesThePlanToTheAnswerAfterTheEvidence() {
    String plan = "{\"parts\":[{\"part\":\"refund time\",\"passages\":[\"E1\"],\"answered\":true}],\"followUps\":[],"
        + "\"conflicts\":[],\"outline\":[\"E1 states the processing time.\"]}";
    when(model.complete(any(), any(), any(), any())).thenAnswer(call ->
        DeepResearch.SYSTEM.equals(call.getArgument(1)) ? new Completion(plan, 10, 5)
            : new Completion(json(true, "Five business days.", GOOD_QUOTE), 10, 5));
    service.setResearch(new DeepResearch(model, new ObjectMapper(), retrieval));

    Result result = service.answer(user, "How long do refunds take?", "req-1", null, "balanced", false, List.of(), true).result();

    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.thinking()).contains("Matched each part to its evidence: refund time (E1).",
        "Reasoning step 1: E1 states the processing time.");
    var prompts = org.mockito.ArgumentCaptor.forClass(String.class);
    verify(model, org.mockito.Mockito.atLeastOnce()).complete(any(), any(), prompts.capture(), any());
    String answerPrompt = prompts.getAllValues().stream().filter(text -> text.contains("<research_notes>")).findFirst().orElseThrow();
    assertThat(answerPrompt.indexOf("<evidence id=\"E1\"")).isLessThan(answerPrompt.indexOf("<research_notes>"));
    assertThat(answerPrompt).contains("1. E1 states the processing time.");
  }

  @Test
  void normalAnswersCarryNoThinking() {
    assertThat(run(ok()).thinking()).isNull();
  }

  @Test
  void unsupportedSentencesCanBeCutFromAnAnswer() {
    String answer = "Employees get **20 working days** of paid leave.\n\n1. Submit the request in the HR portal.\n"
        + "2. The manager approves it.\n\nThe reference note gives a two-week notice period, which differs from the policy.";
    String trimmed = AnswerService.withoutClaims(answer, List.of("The reference note gives a two-week notice period"));
    assertThat(trimmed).doesNotContain("two-week").contains("20 working days").contains("1. Submit the request");
    assertThat(AnswerService.withoutClaims(answer, List.of("x"))).isEqualTo(answer);
  }

  @Test
  void theSearchDraftIsNeverAPartOfTheQuestion() {
    var rewrite = new QueryRewriter.Rewrite(List.of("annual leave days", "how to request leave", "Employees receive twenty days..."), null,
        List.of("annual leave days", "how to request leave"));
    assertThat(rewrite.parts()).hasSize(2).doesNotContain("Employees receive twenty days...");
  }

  @Test
  void aFailingModelHandsTheQuestionToTheNextHealthyModelAndTheOutcomeNamesIt() {
    UUID backupId = UUID.randomUUID();
    LlmClient.Target backupTarget =
        new LlmClient.Target(backupId.toString(), "api", "openai-compatible", "https://example.com", "b", "k", 100, 30);
    ModelService.Selected backup = new ModelService.Selected(backupId, "Backup", backupTarget);
    when(models.fallbackAfter(any())).thenReturn(java.util.Optional.of(backup));
    when(model.complete(org.mockito.ArgumentMatchers.argThat(t -> t != null && t.modelId().equals(modelId.toString())), any(), any(),
        any())).thenThrow(new ProviderException("provider HTTP 503", null));
    when(model.complete(org.mockito.ArgumentMatchers.eq(backupTarget), any(), any(), any()))
        .thenReturn(new Completion(ok(), 10, 5));

    AnswerService.Outcome outcome = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false);

    assertThat(outcome.result().kind()).isEqualTo("answer");
    assertThat(outcome.model().id()).isEqualTo(backupId);
    assertThat(models.health().view(modelId).consecutiveFailures()).isEqualTo(1);
    assertThat(models.health().view(backupId).lastSuccessAt()).isNotNull();
  }

  @Test
  void withNoHealthyModelLeftTheProviderFailureStillReachesThePerson() {
    when(models.fallbackAfter(any())).thenReturn(java.util.Optional.empty());
    when(model.complete(any(), any(), any(), any())).thenThrow(new ProviderException("provider HTTP 429", null));

    assertThatThrownBy(() -> service.answer(user, "q", "r", null))
        .isInstanceOfSatisfying(UnavailableException.class, e -> assertThat(e.code()).isEqualTo("provider-rate-limited"));
  }

  /** Regression: deep research added a second hit for a listed document, so a response named one source twice. */
  @Test
  void onePerDocumentMergesRepeatedDocumentsAndRenumbersRanks() {
    UUID other = UUID.randomUUID();
    Row first = new Row(doc, "kb-all", "Refund policy", null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    Row second = new Row(other, "kb-all", "Brief", null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    Passage a = new Passage("kb-all", "a", 1, "first passage", 0.9);
    Passage b = new Passage("kb-all", "b", 2, "second passage", 0.8);
    Passage c = new Passage("kb-all", "c", 3, "later passage", 0.7);
    List<Hit> merged = AnswerService.onePerDocument(List.of(new Hit(1, first, List.of(a)), new Hit(2, second, List.of(b)),
        new Hit(2, first, List.of(c, a))));
    assertThat(merged).extracting(hit -> hit.document().id()).containsExactly(doc, other);
    assertThat(merged).extracting(Hit::rank).containsExactly(1, 2);
    assertThat(merged.get(0).passages()).containsExactly(a, c);
  }
}
