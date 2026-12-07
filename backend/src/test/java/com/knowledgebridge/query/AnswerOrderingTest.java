package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.gbrain.Passage;
import java.util.List;
import org.junit.jupiter.api.Test;

class AnswerOrderingTest {
  private static RetrievalService.Hit hit(int rank, double score) {
    return new RetrievalService.Hit(rank, null, List.of(new Passage("kb-all", "kb-x", rank, "t" + rank, score)));
  }

  @Test
  void bestEvidenceOpensAndSecondBestClosesThePrompt() {
    List<RetrievalService.Hit> hits = List.of(hit(1, .9), hit(2, .8), hit(3, .7), hit(4, .6), hit(5, .5));
    assertThat(AnswerService.edgesFirst(hits)).extracting(RetrievalService.Hit::rank).containsExactly(1, 3, 5, 4, 2);
    assertThat(AnswerService.edgesFirst(hits.subList(0, 2))).extracting(RetrievalService.Hit::rank).containsExactly(1, 2);
  }

  @Test
  void followUpsAreRecognised() {
    assertThat(QueryRewriter.looksLikeFollowUp("And on the Team plan?")).isTrue();
    assertThat(QueryRewriter.looksLikeFollowUp("What about Asia Pacific?")).isTrue();
    assertThat(QueryRewriter.looksLikeFollowUp("How long is it kept?")).isTrue();
    assertThat(QueryRewriter.looksLikeFollowUp("How many dashboards does the Starter plan include?")).isFalse();
  }

  @Test
  void onlyWeakOrComplexQuestionsAreRewritten() {
    List<RetrievalService.Hit> strong = List.of(hit(1, .9), hit(2, .8));
    assertThat(QueryRewriter.worthRewriting("What is the refund window?", strong)).isFalse();
    assertThat(QueryRewriter.worthRewriting("What is the refund window?", List.of(hit(1, .3), hit(2, .2)))).isTrue();
    assertThat(QueryRewriter.worthRewriting("What is the refund window?", List.of(hit(1, .9)))).isTrue();
    assertThat(QueryRewriter.worthRewriting("When is the migration? And who sends the freeze notice?", strong)).isTrue();
  }

  @Test
  void anOlderVersionNoteIsDroppedUnlessTheQuestionAsksAboutChanges() {
    String answer = "**CSV** and **Parquet** exports are on every plan. The older version 1 FAQ listed only CSV, so Parquet was added later.";
    assertThat(AnswerService.withoutOlderVersionNotes(answer, "Which export formats are available on all plans?"))
        .isEqualTo("**CSV** and **Parquet** exports are on every plan.");
    assertThat(AnswerService.withoutOlderVersionNotes(answer, "What changed in the export formats?")).isEqualTo(answer);
    assertThat(AnswerService.withoutOlderVersionNotes(
        "The Team plan includes **40 dashboards** under the current version 2 FAQ, which replaces the older version 1 figure of 25.",
        "How many dashboards does the Team plan include?"))
        .isEqualTo("The Team plan includes **40 dashboards** under the current version 2 FAQ.");
    String plain = "Team has chat support within **4 business hours**.\n\n- Enterprise has a named manager.";
    assertThat(AnswerService.withoutOlderVersionNotes(plain, "What is the chat support time on Team?")).isEqualTo(plain);
  }
}
