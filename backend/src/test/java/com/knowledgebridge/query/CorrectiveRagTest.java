package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.quality.AnswerJudge;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CorrectiveRagTest {
  private final ObjectMapper mapper = new ObjectMapper();
  private final ModelService.Selected model = new ModelService.Selected(UUID.randomUUID(), "m",
      new LlmClient.Target("m", "cloud", "openai-compatible", "https://x", "m", "k", 1000, 30));

  private LlmRouter replying(String json) {
    LlmRouter router = mock(LlmRouter.class);
    when(router.complete(any(), anyString(), anyString(), any())).thenReturn(new LlmClient.Completion(json, 10, 5, null, 0, 15));
    return router;
  }

  private static RetrievalService.Hit hit(int rank, String... texts) {
    List<Passage> passages = new java.util.ArrayList<>();
    for (String t : texts) passages.add(new Passage("kb-all", "kb-" + rank, passages.size(), t, 0.5));
    return new RetrievalService.Hit(rank, null, passages);
  }

  @Test
  void graderKeepsOnlyHelpfulPassagesInOrder() {
    var grader = new PassageGrader(replying("{\"helpful\":[1,3]}"), mapper);
    var graded = grader.grade(model, "q", List.of(hit(1, "a", "b"), hit(2, "c")));
    assertThat(graded.graded()).isTrue();
    assertThat(graded.hits()).hasSize(2);
    assertThat(graded.hits().get(0).passages()).extracting(Passage::text).containsExactly("a");
    assertThat(graded.hits().get(1).passages()).extracting(Passage::text).containsExactly("c");
    assertThat(graded.hits()).extracting(RetrievalService.Hit::rank).containsExactly(1, 2);
  }

  @Test
  void graderFailureKeepsEverything() {
    var grader = new PassageGrader(replying("not json"), mapper);
    var hits = List.of(hit(1, "a"));
    var graded = grader.grade(model, "q", hits);
    assertThat(graded.graded()).isFalse();
    assertThat(graded.hits()).isSameAs(hits);
    assertThat(new PassageGrader(replying("{\"helpful\":[]}"), mapper).grade(model, "q", hits).hits()).isEmpty();
  }

  @Test
  void rewriteAddsTheHypotheticalDraftAsTheLastQuery() {
    var rewriter = new QueryRewriter(replying("{\"queries\":[\"refund window\",\"refund period days\"],\"draft\":\"Customers may request a refund within 30 days.\"}"), mapper);
    var rewrite = rewriter.rewrite(model, "How long can I ask for my money back?");
    assertThat(rewrite.queries()).containsExactly("refund window", "refund period days", "Customers may request a refund within 30 days.");
  }

  @Test
  void judgeTreatsAnyUnsupportedClaimAsUnfaithfulAndClampsRelevance() throws Exception {
    var judge = new AnswerJudge(replying("{\"faithful\":true,\"unsupported\":[\"ships on Monday\"],\"relevance\":9}"), mapper);
    var verdict = judge.judge(model, "q", "a", List.of("quote"));
    assertThat(verdict.faithful()).isFalse();
    assertThat(verdict.relevance()).isEqualTo(5);
    assertThatThrownBy(() -> new AnswerJudge(replying("oops"), mapper).judge(model, "q", "a", List.of())).isInstanceOf(Exception.class);
  }
}
