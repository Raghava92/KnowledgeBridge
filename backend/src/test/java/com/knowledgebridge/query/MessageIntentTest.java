package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class MessageIntentTest {
  private static boolean chat(String message) {
    return MessageIntent.read(message).conversational();
  }

  @Test
  void conversationIsRepliedToWithoutASearch() {
    for (String message : List.of("Hi", "1. Hi", "- hello", "Hello", "hey there!", "Good morning", "Thanks a lot", "thank you so much", "bye",
        "Who are you?", "What can you do?", "what are your capabilities", "How are you doing today?", "Hi, who are you?",
        "ok great thanks", "What's new?", "Update me with the latest company changes", "any updates?", "catch me up",
        "what's new in the knowledge base", "Hello KnowledgeBridge, what can you help me with?")) {
      assertThat(chat(message)).as(message).isTrue();
    }
  }

  @Test
  void aRealQuestionStaysAQuestionEvenAfterAGreeting() {
    for (String message : List.of("What is Knowledge Bridge project and whoever involved?", "Hi, what is the remote work policy?",
        "What's new in the leave policy?", "Thanks, and how many vacation days do interns get?", "What about Arthur Choi?",
        "Who approves travel expenses?", "Help me find the onboarding checklist", "latest changes to the expense policy")) {
      assertThat(chat(message)).as(message).isFalse();
    }
  }

  @Test
  void updatesAreTheirOwnKind() {
    assertThat(MessageIntent.read("What's new?").kinds()).contains(MessageIntent.Kind.UPDATES);
    assertThat(MessageIntent.read("Hi! Any updates?").kinds()).contains(MessageIntent.Kind.GREETING, MessageIntent.Kind.UPDATES);
  }

  @Test
  void onlyShortRemarksWithoutQuestionFormFallBackToConversation() {
    assertThat(MessageIntent.casualWithoutEvidence("nice one")).isTrue();
    assertThat(MessageIntent.casualWithoutEvidence("What is the budget?")).isFalse();
    assertThat(MessageIntent.casualWithoutEvidence("list the vendors")).isFalse();
    assertThat(MessageIntent.casualWithoutEvidence("quarterly revenue numbers for the northern region please")).isFalse();
  }

  @Test
  void followUpsAreDetectedCarefully() {
    List<String> earlier = List.of("What is the travel policy?");
    for (String question : List.of("And for interns?", "What about Asia Pacific?", "How long is it kept?", "Tell me more",
        "why?", "Who else?", "the previous one", "for contractors?", "Same for the London office",
        "Who are involved in this project?", "What are the deadlines and owners of this project and its budget?")) {
      assertThat(ConversationContext.decide(question, earlier).followUp()).as(question).isTrue();
    }
    for (String question : List.of("How many dashboards does the Starter plan include?", "Who approves the travel policy and how is it reviewed?",
        "Is it possible to work remotely from another country?", "What is the onboarding checklist for engineers?",
        "Is there a parking allowance for new employees?")) {
      assertThat(ConversationContext.decide(question, earlier).followUp()).as(question).isFalse();
    }
    assertThat(ConversationContext.decide("And for interns?", List.of()).followUp()).isFalse();
  }

  @Test
  void howToQuestionsGetTheGuideForTheAskersRole() {
    var add = ProductGuide.match("How do I add knowledge?", true).orElseThrow();
    assertThat(add.title()).isEqualTo("Add knowledge");
    assertThat(ProductGuide.answer(add, true)).contains("1. Open **Knowledge**");
    assertThat(ProductGuide.answer(add, false)).contains("done by an administrator").doesNotContain("1. Open");
    assertThat(ProductGuide.match("How can I connect my Slack account?", false).orElseThrow().title()).isEqualTo("Connect your apps");
    assertThat(ProductGuide.match("how to set a reminder", false).orElseThrow().adminOnly()).isFalse();
    assertThat(ProductGuide.match("How do I submit my travel expenses?", true)).isEmpty();
    assertThat(ProductGuide.match("What is the leave policy?", true)).isEmpty();
  }

  @Test
  void helpListsNeverShowAdministrationToPeopleWhoAreNotAdministrators() {
    String user = ConversationReplies.builtIn(MessageIntent.read("Hi"), "Lee", ConversationReplies.Workspace.unknown(), false);
    assertThat(user).doesNotContain("Add knowledge").doesNotContain("People and access").doesNotContain("Needs your attention");
    var withAttention = new ConversationReplies.Workspace(5, 1, List.of(), List.of(), List.of(), List.of("**2** items failed to process"));
    String admin = ConversationReplies.builtIn(MessageIntent.read("Hello"), "Ana", withAttention, true);
    assertThat(admin).contains("**Needs your attention**").contains("2** items failed");
  }

  @Test
  void repliesKeepTheirLayoutAndNeverClaimAnEmptyBaseWhenTheCountIsUnknown() {
    String tidy = ConversationReplies.tidy("Hi Ana.\n**How I can help**\n* one\n* two\nBye");
    assertThat(tidy).contains("**How I can help**\n- one\n- two");
    var unknown = ConversationReplies.Workspace.unknown();
    var reading = MessageIntent.read("Hi");
    String facts = ConversationReplies.facts(new com.knowledgebridge.auth.KbPrincipal(1, "a@b.c", "Ana Lee", "ADMIN", "x"), "Ana",
        unknown, reading);
    assertThat(facts).contains("Knowledge size: unknown").doesNotContain("(empty)");
    String builtIn = ConversationReplies.builtIn(MessageIntent.read("What's new?"), "Ana", unknown, false);
    assertThat(builtIn).contains("Nothing in the knowledge base");
  }
}
