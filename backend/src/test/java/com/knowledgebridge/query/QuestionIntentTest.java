package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.query.QuestionIntent.Ask;
import org.junit.jupiter.api.Test;

class QuestionIntentTest {
  @Test
  void overviewQuestionsAreRecognisedHoweverTheyAreWorded() {
    for (String q : new String[] {"What is this one about?", "what's this about", "Summarize the Support Portal project",
        "Give me a summary of the onboarding folder", "What is this project?", "what this folder is", "Tell me about Slack",
        "What does this document say?", "What is the Q3 planning call about?", "key points of the handbook", "Describe this",
        "Can you explain what these files cover?", "Overview of the warehouse SOP"}) {
      assertThat(QuestionIntent.overview(q)).as(q).isTrue();
    }
  }

  @Test
  void factQuestionsAreNotOverviews() {
    for (String q : new String[] {"How many annual leave days do employees get?", "By what time must PRIORITY orders be picked?",
        "What is the chat support response time on the Team plan?", "Who approves refunds?", "How much leave can I carry over?"}) {
      assertThat(QuestionIntent.overview(q)).as(q).isFalse();
    }
  }

  @Test
  void theTopicKeepsOnlyTheSubject() {
    assertThat(QuestionIntent.topic("Summarize the Support Portal project")).isEqualTo("Support Portal project");
    assertThat(QuestionIntent.topic("What is this one about?")).isEmpty();
  }

  @Test
  void theKindOfAnswerFollowsTheQuestionWord() {
    assertThat(QuestionIntent.ask("Who approves refunds?")).isEqualTo(Ask.PERSON);
    assertThat(QuestionIntent.ask("By what time must PRIORITY orders be picked?")).isEqualTo(Ask.TIME);
    assertThat(QuestionIntent.ask("How long do refunds take?")).isEqualTo(Ask.QUANTITY);
    assertThat(QuestionIntent.ask("How do I request leave?")).isEqualTo(Ask.METHOD);
    assertThat(QuestionIntent.ask("Is SSO included on Team?")).isEqualTo(Ask.POLAR);
    assertThat(QuestionIntent.ask("Where is the warehouse?")).isEqualTo(Ask.PLACE);
    assertThat(QuestionIntent.ask("What is the refund window?")).isEqualTo(Ask.THING);
    assertThat(QuestionIntent.ask("Annual leave days per employee?")).isEqualTo(Ask.OPEN);
  }
}
