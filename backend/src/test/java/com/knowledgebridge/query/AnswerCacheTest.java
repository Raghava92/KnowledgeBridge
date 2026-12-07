package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmClient.Completion;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.query.QueryController.Result;
import com.knowledgebridge.query.RetrievalService.Hit;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

/** The answer cache is an optimisation only: it must reuse a finished answer and never get in the way of the real work. */
class AnswerCacheTest {
  private final RetrievalService retrieval = mock(RetrievalService.class);
  private final LlmRouter model = mock(LlmRouter.class);
  private final ModelService models = mock(ModelService.class);
  private final ResponseCache cache = mock(ResponseCache.class);
  private final AnswerService service = new AnswerService(retrieval, model, models, new ObjectMapper());
  private final UUID modelId = UUID.randomUUID();
  private final KbPrincipal user = new KbPrincipal(1, "u@x", "U", "USER", "h");
  private final UUID doc = UUID.randomUUID();
  private static final String PASSAGE = "Refunds are processed within five business days of approval.";
  private static final String ANSWER = "{\"answerable\":true,\"answer\":\"Five business days.\",\"summary\":\"\","
      + "\"citations\":[{\"evidenceId\":\"E1\",\"quote\":\"processed within five business days\"}]}";

  @BeforeEach
  void setUp() {
    Row row = new Row(doc, "kb-all", "Refund policy", null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    Passage passage = new Passage("kb-all", GbrainIndex.slug(doc.toString()), 1, PASSAGE, 0.9);
    when(retrieval.search(any(), any())).thenReturn(List.of(new Hit(1, row, List.of(passage))));
    when(models.health()).thenReturn(new com.knowledgebridge.models.ModelHealth());
    when(models.resolve(any(), org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(new ModelService.Selected(modelId, "Test",
        new LlmClient.Target(modelId.toString(), "api", "openai-compatible", "https://example.com", "m", "k", 100, 30)));
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(ANSWER, 10, 5));
    when(cache.valid(any(), any(), any())).thenReturn(true);
    service.setCache(cache);
  }

  @Test
  void aFinishedAnswerIsStoredAndTheSecondAskerGetsItWithoutAnyModelCall() throws Exception {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k1", "s1"));
    when(cache.get("k1")).thenReturn(Optional.empty());

    AnswerService.Outcome first = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false);

    assertThat(first.result().kind()).isEqualTo("answer");
    assertThat(first.result().cached().state()).isEqualTo("new");
    org.mockito.ArgumentCaptor<Object> stored = org.mockito.ArgumentCaptor.forClass(Object.class);
    verify(cache).store(eq("k1"), eq("answer"), stored.capture(), eq("s1"), anyString());

    String json = new ObjectMapper().writeValueAsString(stored.getValue());
    when(cache.get("k1")).thenReturn(Optional.of(new ResponseCache.Stored(json, Instant.parse("2026-10-21T10:00:00Z"))));
    AnswerService.Outcome second = service.answer(user, "how long do refunds take", "r2", null, "balanced", false);

    verify(model, times(2)).complete(any(), any(), any(), any()); // the first answer, then only a rewording of it
    assertThat(second.result().answer()).isEqualTo("Five business days.");
    assertThat(second.result().cached().state()).isEqualTo("saved");
    assertThat(second.result().cached().at()).isEqualTo("2026-10-21T10:00:00Z");
    assertThat(second.result().request().requestId()).isEqualTo("r2");
    assertThat(second.promptTokens()).isLessThan(100); // far less than a full answer: no evidence is sent again
  }

  @Test
  void askingFreshSkipsTheCacheButStillRefreshesIt() {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k1", "s1"));

    service.answer(user, "How long do refunds take?", "r1", null, "balanced", true);

    verify(cache, never()).get(any());
    verify(model).complete(any(), any(), any(), any());
    verify(cache).store(eq("k1"), eq("answer"), any(), eq("s1"), anyString());
  }

  @Test
  void aGapIsNeverCached() {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k1", "s1"));
    when(cache.get("k1")).thenReturn(Optional.empty());
    when(model.complete(any(), any(), any(), any()))
        .thenReturn(new Completion("{\"answerable\":false,\"answer\":\"\",\"summary\":\"\",\"citations\":[]}", 1, 1));

    Result result = service.answer(user, "Unknown?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("gap");
    verify(cache, never()).store(any(), any(), any(), any(), any());
  }

  @Test
  void anUnreadableCachedEntryIsDiscardedAndTheRealWorkRuns() {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k1", "s1"));
    when(cache.get("k1")).thenReturn(Optional.of(new ResponseCache.Stored("{not json", Instant.now())));

    Result result = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false).result();

    verify(cache).discard("k1");
    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.cached().state()).isEqualTo("new");
  }

  @Test
  void noKeyMeansNoCachingAtAll() {
    when(cache.lookup(any(), any(), anyString(), anyString(), anyString())).thenReturn(null);

    Result result = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.cached()).isNull();
    verify(cache, never()).store(any(), any(), any(), any(), any());
  }

  @Test
  void aBrokenDatabaseNeverBreaksTheCache() {
    JdbcClient broken = mock(JdbcClient.class, invocation -> {
      throw new IllegalStateException("database down");
    });
    ResponseCache failing = new ResponseCache(broken, null, new ObjectMapper());

    assertThat(failing.key("answer", user, "q", "m", "balanced")).isNull();
    assertThat(failing.get("anything")).isEmpty();
    failing.store("anything", "answer", java.util.Map.of("a", 1));
    failing.discard("anything");
    assertThat(failing.stats().entries()).isZero();
  }

  @Test
  void questionsThatDifferOnlyInCaseSpacingAndTrailingPunctuationShareAnEntry() {
    assertThat(ResponseCache.normalize("  How  long do refunds take?? ")).isEqualTo(ResponseCache.normalize("how long do refunds take"));
    assertThat(ResponseCache.normalize("Refund policy")).isNotEqualTo(ResponseCache.normalize("Refund process"));
  }

  @Test
  void lightRewordingsShareAnEntryButDifferentQuestionsDoNot() {
    String base = ResponseCache.normalize("How long do refunds take?");
    assertThat(ResponseCache.normalize("Please tell me how long a refund takes")).isEqualTo(base);
    assertThat(ResponseCache.normalize("how long does a refund take??")).isEqualTo(base);
    assertThat(ResponseCache.normalize("Can you tell me HOW LONG refunds take")).isEqualTo(base);
    assertThat(ResponseCache.normalize("Who approves refunds?")).isNotEqualTo(base);
    assertThat(ResponseCache.normalize("How long do exchanges take?")).isNotEqualTo(base);
    assertThat(ResponseCache.normalize("the of a")).isNotBlank();
  }

  @Test
  void aQuoteThatIsNotAnExactCopyGetsOneCorrectiveRetryBeforeAGapIsReported() {
    String wrong = "{\"answerable\":true,\"answer\":\"Five days.\",\"citations\":[{\"evidenceId\":\"E1\",\"quote\":\"refunds take about five business days\"}]}";
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(wrong, 10, 5), new Completion(ANSWER, 12, 6));

    AnswerService.Outcome outcome = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false);

    assertThat(outcome.result().kind()).isEqualTo("answer");
    verify(model, times(2)).complete(any(), any(), any(), any());
    assertThat(outcome.promptTokens()).isEqualTo(22);
    assertThat(outcome.completionTokens()).isEqualTo(11);
  }

  @Test
  void aModelThatDeclinesIsAskedToReReadOnceThenTheGapStands() {
    when(model.complete(any(), any(), any(), any()))
        .thenReturn(new Completion("{\"answerable\":false,\"answer\":\"\",\"citations\":[]}", 1, 1));

    Result result = service.answer(user, "Unknown?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("gap");
    // first look, re-read, the two best passages alone, and the request to point at the answering sentences
    verify(model, times(4)).complete(any(), any(), any(), any());
  }

  @Test
  void whenEveryWrittenAnswerIsDeclinedTheSentencesTheModelPointsToBecomeTheAnswer() {
    String declined = "{\"answerable\":false,\"answer\":\"\",\"citations\":[]}";
    String pointed = "{\"answerable\":true,\"answer\":\"x\",\"citations\":[{\"evidenceId\":\"E1\",\"quote\":\"" + PASSAGE + "\"}]}";
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(declined, 1, 1), new Completion(declined, 1, 1),
        new Completion(declined, 1, 1), new Completion(pointed, 1, 1));

    Result result = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.answer()).isEqualTo(PASSAGE);
    assertThat(result.citations()).extracting(QueryController.Citation::snippet).containsExactly(PASSAGE);
  }

  @Test
  void aDeclinedFirstReplyThatTheReReadFixesBecomesAnAnswerAndIsRecorded() {
    AnswerDiagnostics diagnostics = new AnswerDiagnostics();
    service.setDiagnostics(diagnostics);
    when(model.complete(any(), any(), any(), any()))
        .thenReturn(new Completion("{\"answerable\":false,\"answer\":\"\",\"citations\":[]}", 1, 1), new Completion(ANSWER, 1, 1));

    Result result = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("answer");
    var snapshot = diagnostics.snapshot();
    assertThat(snapshot.answered()).isEqualTo(1);
    assertThat(snapshot.gaps()).isZero();
    assertThat(snapshot.recent().get(0).kind()).isEqualTo("rescued");
    assertThat(snapshot.recent().get(0).reason()).isEqualTo("model_declined");
  }

  @Test
  void aSimilarSavedQuestionIsReusedWithoutAModelCall() throws Exception {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k2", "s1"));
    when(cache.get("k2")).thenReturn(Optional.empty());
    String json = new ObjectMapper().writeValueAsString(service.answer(user, "How long do refunds take?", "r0", null, "balanced", true).result());
    when(cache.similar(eq("s1"), anyString())).thenReturn(List.of(
        new ResponseCache.Stored(json, Instant.parse("2026-10-21T10:00:00Z"), "k-saved", "How long do refunds take?", 0)));
    org.mockito.Mockito.clearInvocations(model);

    AnswerService.Outcome outcome = service.answer(user, "Refunds take how long", "r1", null, "balanced", false);

    assertThat(outcome.result().cached().state()).isEqualTo("saved");
    verify(model, times(1)).complete(any(), any(), any(), any()); // only the rewording
    verify(cache).alias("k2", "k-saved", "s1", "Refunds take how long"); // the next time this wording is found at once
  }

  @Test
  void aSimilarlyWordedQuestionAboutSomethingElseIsAnsweredForReal() throws Exception {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k3", "s1"));
    when(cache.get("k3")).thenReturn(Optional.empty());
    String json = new ObjectMapper().writeValueAsString(service.answer(user, "How long do refunds take?", "r0", null, "balanced", true).result());
    when(cache.similar(eq("s1"), anyString())).thenReturn(List.of(
        new ResponseCache.Stored(json, Instant.now(), "k-saved", "How long do refunds take?", 0)));
    org.mockito.Mockito.clearInvocations(model, cache);
    when(cache.valid(any(), any(), any())).thenReturn(true);

    AnswerService.Outcome outcome = service.answer(user, "Who approves refunds?", "r1", null, "balanced", false);

    assertThat(outcome.result().cached().state()).as("a person is asked for, not a duration").isEqualTo("new");
    verify(cache, never()).alias(any(), any(), any(), any());
  }

  @Test
  void anAnswerWhoseCitedItemChangedIsNotReused() throws Exception {
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k4", "s1"));
    String json = new ObjectMapper().writeValueAsString(service.answer(user, "How long do refunds take?", "r0", null, "balanced", true).result());
    when(cache.get("k4")).thenReturn(Optional.of(new ResponseCache.Stored(json, Instant.now(), "k4", "How long do refunds take?", 0)));
    when(cache.valid(any(), any(), any())).thenReturn(false);
    org.mockito.Mockito.clearInvocations(model);

    AnswerService.Outcome outcome = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false);

    assertThat(outcome.result().cached().state()).isEqualTo("new");
    verify(model, times(1)).complete(any(), any(), any(), any()); // a full answer, no rewording of the old one
  }

  private static String declined() {
    return "{\"answerable\":false,\"answer\":\"\",\"citations\":[]}";
  }

  @Test
  void whenTheModelKeepsDecliningButTheTextMatchesTheQuestionTheMatchingSentenceIsTheAnswer() {
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(declined(), 1, 1));

    AnswerService.Outcome outcome = service.answer(user, "Refunds processed within five business days approval?", "r1", null, "balanced", false);

    assertThat(outcome.result().kind()).isEqualTo("answer");
    assertThat(outcome.result().answer()).contains("Refunds are processed within five business days of approval.");
    assertThat(outcome.result().citations()).hasSize(1);
    assertThat(outcome.result().citations().get(0).snippet()).isEqualTo("Refunds are processed within five business days of approval.");
  }

  @Test
  void anUnrelatedQuestionWithWeakEvidenceEndsAfterOneModelCall() {
    Row row = new Row(doc, "kb-all", "Refund policy", null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    Passage weak = new Passage("kb-all", GbrainIndex.slug(doc.toString()), 1, PASSAGE, 0.35);
    when(retrieval.search(any(), any())).thenReturn(List.of(new Hit(1, row, List.of(weak))));
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(declined(), 1, 1));

    Result result = service.answer(user, "What was company revenue last quarter?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("gap");
    verify(model, times(1)).complete(any(), any(), any(), any());
  }

  @Test
  void oneAlteredQuoteAmongExactOnesDoesNotThrowTheAnswerAway() {
    String mixed = "{\"answerable\":true,\"answer\":\"Five days.\",\"citations\":[{\"evidenceId\":\"E1\",\"quote\":\"processed within five business days\"},"
        + "{\"evidenceId\":\"E1\",\"quote\":\"processed within six business days\"}]}";
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(mixed, 1, 1));

    Result result = service.answer(user, "How long do refunds take?", "r1", null, "balanced", false).result();

    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.citations()).extracting(c -> c.snippet()).containsExactly("processed within five business days");
  }

  @Test
  void aRewordingThatLosesANumberIsDiscardedAndTheCheckedWordingIsKept() throws Exception {
    String fiveAnswer = "{\"answerable\":true,\"answer\":\"Refunds take **5** business days.\",\"citations\":[{\"evidenceId\":\"E1\",\"quote\":\"processed within five business days\"}]}";
    when(cache.lookup(eq("answer"), any(), anyString(), anyString(), anyString())).thenReturn(new ResponseCache.Lookup("k1", "s1"));
    when(cache.get("k1")).thenReturn(Optional.empty());
    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion(fiveAnswer, 1, 1));
    org.mockito.ArgumentCaptor<Object> stored = org.mockito.ArgumentCaptor.forClass(Object.class);
    service.answer(user, "How long do refunds take?", "r1", null, "balanced", false);
    verify(cache).store(eq("k1"), eq("answer"), stored.capture(), eq("s1"), anyString());
    when(cache.get("k1")).thenReturn(Optional.of(new ResponseCache.Stored(new ObjectMapper().writeValueAsString(stored.getValue()), Instant.now())));

    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion("{\"answer\":\"It takes a few business days.\"}", 1, 1));
    assertThat(service.answer(user, "how long do refunds take", "r2", null, "balanced", false).result().answer()).isEqualTo("Refunds take **5** business days.");

    when(model.complete(any(), any(), any(), any())).thenReturn(new Completion("{\"answer\":\"Expect your money back in **5** business days.\"}", 1, 1));
    assertThat(service.answer(user, "how long do refunds take", "r3", null, "balanced", false).result().answer()).isEqualTo("Expect your money back in **5** business days.");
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
  void typographyInAQuoteDoesNotMakeItInvalidButChangedWordsStillDo() {
    java.util.Map<String, String> evidence = java.util.Map.of("E1", "The CEO said it’s “five business days” – always.");
    assertThat(CitationValidator.validate(List.of(new CitationValidator.Claimed("E1", "it's \"five business days\" - always")), evidence)).isNotNull();
    assertThat(CitationValidator.validate(List.of(new CitationValidator.Claimed("E1", "it's \"six business days\" - always")), evidence)).isNull();
    assertThat(CitationValidator.validate(List.of(new CitationValidator.Claimed("E1", "it's \"five business days\" - always")), evidence))
        .as("the stored quote is the evidence's own text").extracting(CitationValidator.Accepted::quote)
        .containsExactly("it’s “five business days” – always");
  }
}
