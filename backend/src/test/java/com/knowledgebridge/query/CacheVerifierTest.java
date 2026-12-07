package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.query.QueryController.Citation;
import com.knowledgebridge.query.QueryController.Result;
import com.knowledgebridge.query.RetrievalService.Hit;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** A saved answer is reused for another wording only when the wording asks the same thing and the evidence agrees. */
class CacheVerifierTest {
  private static final UUID FAQ = UUID.randomUUID();
  private static final UUID OTHER = UUID.randomUUID();
  private static final String TEAM_QUOTE = "Team has chat support within 4 business hours";

  private static Result answer(String text, String quote) {
    return new Result("answer", null, text, null, List.of(new Citation(FAQ.toString(), quote, null)), List.of(), null, null, null);
  }

  private static Hit hit(int rank, UUID id, String text) {
    Row row = new Row(id, "kb-all", "Doc " + rank, null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    return new Hit(rank, row, List.of(new Passage("kb-all", GbrainIndex.slug(id.toString()), 1, text, 0.8)));
  }

  @Test
  void aDifferentPlanNumberOrNegationIsADifferentQuestion() {
    Result team = answer("On the **Team** plan, chat support answers within **4 business hours**.", TEAM_QUOTE);
    String saved = "What is the chat support response time on the Team plan?";

    assertThat(CacheVerifier.sameQuestion("What is the chat support response time on the Starter plan?", saved, team)).isFalse();
    assertThat(CacheVerifier.sameQuestion("Chat support response time for Enterprise plan?", saved, team)).isFalse();
    assertThat(CacheVerifier.sameQuestion("How many dashboards are on the Team plan?", "How many users are on the Team plan?",
        answer("The Team plan includes 40 dashboards and 25 users.", "The Team plan includes 40 dashboards and 25 users"))).isFalse();
    assertThat(CacheVerifier.sameQuestion("Can I carry over 5 days?", "Can I carry over 10 days?", team)).isFalse();
    assertThat(CacheVerifier.sameQuestion("Which plans do not include SSO?", "Which plans include SSO?", team)).isFalse();
    assertThat(CacheVerifier.sameQuestion("What is the maximum refund?", "What is the minimum refund?", team)).isFalse();
  }

  @Test
  void aDifferentKindOfAnswerIsADifferentQuestion() {
    Result refunds = answer("Refunds take **five business days**.", "processed within five business days");
    assertThat(CacheVerifier.sameQuestion("Who approves refunds?", "How long do refunds take?", refunds)).isFalse();
    assertThat(CacheVerifier.sameQuestion("When are refunds processed?", "How long do refunds take?", refunds)).isFalse();
    assertThat(CacheVerifier.sameQuestion("Summarize the refund policy", "How long do refunds take?", refunds)).isFalse();
  }

  @Test
  void rewordingsOfTheSameQuestionShareTheAnswer() {
    Result leave = answer("Employees get **25 days** of annual leave a year.",
        "Full-time employees receive 25 days of paid annual leave per calendar year");
    String saved = "How many annual leave days do employees get?";

    assertThat(CacheVerifier.sameQuestion("how many annual leave days do employees get", saved, leave)).isTrue();
    assertThat(CacheVerifier.sameQuestion("How much annual leave can I take?", saved, leave)).isTrue();
    assertThat(CacheVerifier.sameQuestion("Annual leave days per employee?", saved, leave)).isTrue();
    assertThat(CacheVerifier.sameQuestion("How many sick days do employees get?", saved, leave)).isFalse();
  }

  @Test
  void theNewSearchMustPutACitedItemFirstAndContainEveryQuote() {
    Result team = answer("Four business hours.", TEAM_QUOTE);
    String passage = "Starter has e-mail support. " + TEAM_QUOTE + ". Enterprise has a named support manager.";

    assertThat(CacheVerifier.sameEvidence(team, List.of(hit(1, FAQ, passage), hit(2, OTHER, "unrelated")))).isTrue();
    assertThat(CacheVerifier.sameEvidence(team, List.of(hit(1, OTHER, "unrelated"), hit(2, FAQ, passage))))
        .as("another item ranks first now").isFalse();
    assertThat(CacheVerifier.sameEvidence(team, List.of(hit(1, FAQ, "Team has chat support within 8 business hours."))))
        .as("the quoted text changed").isFalse();
    assertThat(CacheVerifier.sameEvidence(team, List.of())).isFalse();
  }
}
