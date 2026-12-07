package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** A follow-up rewrite must name its subject; one that only points back at the conversation is not used for search. */
class QueryRewriterPointsBackTest {

  @Test
  void rewriteThatQuotesTheEarlierQuestionIsRejected() {
    // Seen on 2026-12-06: "Whoever involved in making this?" after "What is this project about?" came back like this
    // and the search found nothing, so the chat offered "Request missing knowledge".
    assertThat(QueryRewriter.pointsBack(
        "Who is involved in making the project described in the earlier question, \"What is this project about?\"?")).isTrue();
    assertThat(QueryRewriter.pointsBack("What did the previous answer say about pricing?")).isTrue();
  }

  @Test
  void rewriteThatNamesTheSubjectIsKept() {
    assertThat(QueryRewriter.pointsBack("Who worked on the Knowledge Bridge project?")).isFalse();
    assertThat(QueryRewriter.pointsBack("What is the first step of onboarding?")).isFalse();
    assertThat(QueryRewriter.pointsBack("When is the last day to file the expense report?")).isFalse();
  }
}
