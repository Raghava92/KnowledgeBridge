package com.knowledgebridge.query;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;

/**
 * Decides whether a question depends on the conversation before it, from its wording alone (no model call). Only a question
 * that depends on earlier ones is rewritten with them; every other question is searched exactly as asked, so an unrelated
 * new question is never bent towards the previous topic.
 *
 * <p>Signals that a question depends on earlier ones: it opens like a continuation ("and", "what about", "same for"); it
 * points back ("the previous one", "you mentioned", "above"); it asks for more of the last answer ("tell me more", "why?",
 * "who else"); it is a fragment ("for interns?"); or it leans on a pronoun while naming almost nothing itself ("how long is
 * it kept?"). Dummy pronouns ("is it possible to", "how long does it take to") are not references. A question that names
 * its own subject is standalone even when it uses a pronoun ("What is the travel policy and who approves it?").
 */
public final class ConversationContext {
  private ConversationContext() {}

  private static final int FLAGS = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
  private static final Pattern CONTINUATION = Pattern.compile(
      "^\\s*(?:and|also|plus|then|but|or|so|what\\s+about|how\\s+about|same\\s+(?:for|with|about)|and\\s+for|"
          + "what\\s+if|in\\s+that\\s+case|if\\s+so|otherwise)\\b", FLAGS);
  private static final Pattern POINTS_BACK = Pattern.compile(
      "\\b(?:the\\s+(?:previous|last|above|same|first|second|former|latter)\\s+(?:one|answer|question|point|item|document|file)?|"
          + "you\\s+(?:mentioned|said|listed|cited|just)|(?:mentioned|said|listed)\\s+(?:above|earlier|before)|as\\s+above|"
          + "that\\s+one|those\\s+ones|this\\s+one|the\\s+rest|the\\s+others?|"
          + "(?:this|that|these|those|the\\s+same)\\s+(?:project|projects|policy|policies|document|documents|doc|file|files|meeting|"
          + "recording|video|team|plan|process|feature|product|topic|report|issue|person|people|company|tool|system|item|rule|"
          + "change|update|answer|client|customer|vendor|contract|program|initiative|role|roles|budget|deadline))\\b", FLAGS);
  private static final Pattern MORE = Pattern.compile(
      "^\\s*(?:why\\s*\\??|how\\s+so\\s*\\??|really\\s*\\??|tell\\s+me\\s+more|more\\s+(?:details|detail|info|information)|"
          + "(?:can\\s+you\\s+)?(?:elaborate|expand|explain(?:\\s+(?:more|further|that|this|it))?|go\\s+on|continue)|"
          + "(?:who|what|where|which)\\s+else|anything\\s+else|any\\s+others?|examples?\\s*\\??|in\\s+(?:short|detail|brief))\\b", FLAGS);
  private static final Pattern FRAGMENT = Pattern.compile("^\\s*(?:for|in|on|at|with|without|during|after|before|from|to|by|"
      + "under|over)\\s+[^?.!]{1,40}[?.!]?\\s*$", FLAGS);
  private static final Pattern REFERRING = Pattern.compile("\\b(?:it|its|they|them|their|theirs|this|that|these|those|he|him|his|she|"
      + "her|hers|there|such)\\b", FLAGS);
  private static final Pattern DUMMY = Pattern.compile("\\b(?:is|was|will|would|does|did|can|could)\\s+it\\s+(?:possible|allowed|okay|ok|"
      + "necessary|required|mandatory|true|safe|legal|normal|common)\\b|\\bhow\\s+(?:long|much|many\\s+\\w+)\\s+(?:does|did|will|would)\\s+it\\s+"
      + "(?:take|cost|need)\\b|\\bit\\s+(?:is|was)\\s+(?:possible|allowed|required|necessary|mandatory)\\b|\\bis\\s+there\\b|\\bare\\s+there\\b|"
      + "\\bthere\\s+(?:is|are|was|were)\\b", FLAGS);
  private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*");
  private static final Set<String> STOP = Set.of("a", "an", "the", "and", "or", "but", "of", "to", "in", "on", "at", "for", "with", "by",
      "from", "about", "is", "are", "was", "were", "be", "been", "do", "does", "did", "can", "could", "should", "would", "will",
      "what", "who", "whom", "whose", "when", "where", "why", "which", "how", "many", "much", "long", "i", "me", "my", "we", "our",
      "you", "your", "it", "its", "they", "them", "their", "this", "that", "these", "those", "he", "him", "his", "she", "her",
      "there", "any", "some", "all", "more", "most", "also", "please", "tell", "explain", "show", "give", "list", "get", "have",
      "has", "had", "not", "no", "yes", "if", "so", "than", "then", "such", "same", "else");

  /** The decision and the signal behind it, for the timing log. */
  public record Decision(boolean followUp, String reason) {}

  /** Whether {@code question} depends on {@code earlier} (the conversation's earlier questions, newest last). */
  public static Decision decide(String question, List<String> earlier) {
    if (earlier == null || earlier.isEmpty()) return new Decision(false, "first-question");
    String q = question == null ? "" : question.strip();
    if (q.isEmpty() || q.length() > 400) return new Decision(false, "standalone");
    if (CONTINUATION.matcher(q).find()) return new Decision(true, "continuation");
    if (POINTS_BACK.matcher(q).find()) return new Decision(true, "points-back");
    if (MORE.matcher(q).find()) return new Decision(true, "asks-for-more");
    if (FRAGMENT.matcher(q).matches()) return new Decision(true, "fragment");
    List<String> own = content(q);
    String referring = DUMMY.matcher(q).replaceAll(" ");
    if (REFERRING.matcher(referring).find() && own.size() <= 3) return new Decision(true, "pronoun");
    // Two words or fewer that repeat nothing new ("deadline?") only make sense next to the last question.
    if (own.size() <= 2 && q.split("\\s+").length <= 3) return new Decision(true, "short");
    return new Decision(false, "standalone");
  }

  /** The words of a question that name something, without question words, pronouns and fillers. */
  static List<String> content(String text) {
    Set<String> seen = new HashSet<>();
    return WORD.matcher(text.toLowerCase(Locale.ROOT)).results().map(MatchResult::group)
        .map(word -> word.replace('’', '\''))
        .filter(word -> !STOP.contains(word) && word.length() > 1 && seen.add(word))
        .toList();
  }
}
