package com.knowledgebridge.query;

import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Tells conversation apart from a knowledge question, from the wording alone (no model call, microseconds).
 *
 * <p>Stage one runs before any search: known conversational phrases (greetings, thanks, "who are you", "what can you do",
 * small talk, goodbyes) are removed from the message, and if nothing with meaning is left, the message is conversation.
 * "Hi, what is the leave policy?" keeps "leave policy", so it stays a knowledge question. Stage two
 * ({@link #casualWithoutEvidence}) runs only after a search found nothing usable: a short message that is not phrased as a
 * question is answered conversationally instead of as a knowledge gap.
 */
public final class MessageIntent {
  private MessageIntent() {}

  /** The kinds of conversation a message contains; empty means it is a knowledge question. */
  public enum Kind { GREETING, THANKS, FAREWELL, IDENTITY, CAPABILITIES, WELLBEING, ACKNOWLEDGEMENT, REMARK,
    /** "What's new?", "update me with the latest changes": a digest of recent knowledge base changes, not a search. */
    UPDATES }

  /** What the message is: conversation of these kinds, or (empty) a question for the knowledge base. */
  public record Reading(Set<Kind> kinds) {
    /** True when the message is conversation only, with no question for the knowledge base in it. */
    public boolean conversational() {
      return !kinds.isEmpty();
    }
  }

  private static final int FLAGS = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
  private static final String NAME = "(?:\\s+(?:there|again|all|everyone|team|kb|bot|assistant|knowledge\\s*bridge))?";

  private record Cue(Kind kind, Pattern pattern) {}

  private static final String PLACE = "(?:\\s+(?:in|on|to|for|across|at)\\s+(?:the\\s+)?(?:company|organi[sz]ation|knowledge(?:\\s*base)?|kb|"
      + "workspace|docs|documents|library))?";
  private static final String WHEN = "(?:\\s+(?:recently|lately|today|this\\s+week|this\\s+month|since\\s+yesterday))?";

  private static final List<Cue> CUES = List.of(
      new Cue(Kind.UPDATES, Pattern.compile("\\b(?:update\\s+me|catch\\s+me\\s+up|keep\\s+me\\s+(?:posted|updated)|"
          + "bring\\s+me\\s+up\\s+to\\s+(?:date|speed))(?:\\s+(?:on|with|about))?(?:\\s+(?:the|all|any))?(?:\\s+(?:latest|recent|new))?"
          + "(?:\\s+(?:company|knowledge(?:\\s*base)?|kb|workspace))?(?:\\s+(?:changes|updates|news|additions))?" + WHEN
          + "|\\b(?:what(?:'s|\\s+is|\\s+are)\\s+(?:new|the\\s+latest(?:\\s+(?:changes|updates|news))?|changed)|what\\s+(?:has\\s+)?changed|"
          + "any(?:thing)?\\s+new|any\\s+(?:new\\s+)?(?:updates|changes|additions))" + PLACE + WHEN
          + "|\\b(?:show\\s+me\\s+)?(?:the\\s+)?(?:latest|recent|newest)\\s+(?:company\\s+|knowledge(?:\\s*base)?\\s+)?"
          + "(?:changes|updates|additions|news|files|documents|uploads)" + PLACE + WHEN, FLAGS)),
      new Cue(Kind.GREETING, Pattern.compile("\\b(?:h+i+|hello+|hey+|hiya|howdy|yo|greetings|hola|namaste|"
          + "good\\s+(?:morning|afternoon|evening|day))\\b" + NAME, FLAGS)),
      new Cue(Kind.THANKS, Pattern.compile("\\b(?:thanks?(?:\\s+(?:a\\s+lot|so\\s+much|very\\s+much|again))?|thank\\s+you"
          + "(?:\\s+(?:so|very)\\s+much)?|thx|ty|cheers|much\\s+appreciated|appreciate\\s+(?:it|that|your\\s+help))\\b" + NAME, FLAGS)),
      new Cue(Kind.FAREWELL, Pattern.compile("\\b(?:bye+|goodbye|good\\s+night|see\\s+(?:you|ya)(?:\\s+later)?|take\\s+care|"
          + "talk\\s+(?:to\\s+you\\s+)?later|that'?s\\s+all(?:\\s+for\\s+now)?)\\b" + NAME, FLAGS)),
      new Cue(Kind.IDENTITY, Pattern.compile("\\b(?:who|what)\\s+(?:are|r)\\s+(?:you|u)\\b(?:\\s+exactly)?|"
          + "\\bwhat(?:'s|\\s+is)\\s+your\\s+name\\b|\\bare\\s+you\\s+(?:a\\s+)?(?:bot|robot|human|real|person|an?\\s+ai)\\b|"
          + "\\b(?:introduce|tell\\s+me\\s+about)\\s+yourself\\b|\\bwho\\s+(?:made|built|created)\\s+you\\b", FLAGS)),
      new Cue(Kind.CAPABILITIES, Pattern.compile("\\bwhat\\s+(?:can|do|could)\\s+(?:you|u)\\s+(?:do|help\\s+(?:me\\s+)?with|offer)\\b|"
          + "\\bwhat\\s+are\\s+your\\s+(?:capabilities|features|skills|abilities|functions)\\b|\\byour\\s+capabilities\\b|"
          + "\\bhow\\s+(?:can|do|could)\\s+(?:you|u)\\s+help(?:\\s+me)?\\b|\\bhow\\s+(?:do|should|can)\\s+i\\s+use\\s+(?:you|this|kb|"
          + "knowledge\\s*bridge)\\b|\\bwhat\\s+(?:is|are)\\s+(?:you|u)\\s+(?:for|good\\s+(?:at|for))\\b|"
          + "^\\s*help(?:\\s+me)?\\s*[?!.]*\\s*$|"
          + "\\bwhat\\s+can\\s+i\\s+ask(?:\\s+you)?\\b", FLAGS)),
      new Cue(Kind.WELLBEING, Pattern.compile("\\bhow\\s+(?:are|r)\\s+(?:you|u)(?:\\s+doing)?(?:\\s+today)?\\b|\\bhow'?s\\s+it\\s+going\\b|"
          + "\\bhow\\s+is\\s+(?:it|everything)\\s+going\\b|\\bwhat'?s\\s+up\\b|\\bhow\\s+have\\s+you\\s+been\\b", FLAGS)),
      new Cue(Kind.ACKNOWLEDGEMENT, Pattern.compile("^\\s*(?:ok(?:ay)?|k|cool|great|nice|awesome|perfect|got\\s+it|"
          + "sounds\\s+good|alright|all\\s+right|understood|noted|sure|wow)(?:[\\s,!.]+(?:ok(?:ay)?|cool|great|nice|"
          + "awesome|perfect|got\\s+it|thanks?|thank\\s+you))*\\s*[!.]*\\s*$", FLAGS)));

  /** Words that carry no subject on their own; anything else left after the cues are removed is a real question. */
  private static final Set<String> FILLER = Set.of("a", "an", "the", "and", "or", "but", "so", "please", "pls", "plz", "just",
      "me", "my", "i", "im", "i'm", "you", "your", "u", "it", "is", "are", "am", "be", "to", "for", "with", "of", "on", "in",
      "there", "here", "again", "now", "today", "very", "really", "too", "also", "well", "oh", "ah", "um", "hmm",
      "dear", "friend", "buddy", "mate", "sir", "madam", "everyone", "all", "team", "kb", "bot", "assistant", "knowledge",
      "bridge", "knowledgebridge", "can", "do", "does", "what", "who", "how", "tell", "about", "more", "some", "any", "that",
      "this", "nice", "great", "good", "fine", "ok", "okay", "yes", "no", "yeah", "yep", "nope", "much", "lot", "many");

  /** A list marker ("1.", "2)", "-", "•") at the start of a line: layout, not words. */
  private static final Pattern LIST_MARKER = Pattern.compile("(?m)^\\s*(?:[-*+•]|\\d{1,3}[.)])\\s+");
  private static final Pattern WORD =Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*");

  /** Stage one: reads a message before any search. */
  public static Reading read(String message) {
    String text = message == null ? "" : LIST_MARKER.matcher(message).replaceAll("").strip();
    if (text.isEmpty() || text.length() > 300) return new Reading(EnumSet.noneOf(Kind.class));
    EnumSet<Kind> kinds = EnumSet.noneOf(Kind.class);
    String rest = text;
    for (Cue cue : CUES) {
      Matcher matcher = cue.pattern().matcher(rest);
      if (matcher.find()) {
        kinds.add(cue.kind());
        rest = cue.pattern().matcher(rest).replaceAll(" ");
      }
    }
    if (kinds.isEmpty()) return new Reading(kinds);
    // Something with meaning is left: the conversational words were only an opening, and the rest is a real question.
    return meaningful(rest).isEmpty() ? new Reading(kinds) : new Reading(EnumSet.noneOf(Kind.class));
  }

  private static final Pattern QUESTION_FORM = Pattern.compile("\\?|^\\s*(?:what|who|whom|whose|when|where|why|which|how|is|are|"
      + "was|were|do|does|did|can|could|should|would|will|has|have|had|list|show|find|give|tell|explain|describe|summar\\w*|"
      + "compare)\\b", FLAGS);

  /**
   * Stage two, after a search found nothing usable: true for a short message (at most five words) that is not phrased as a
   * question or a request, such as "morning all" or "nice one". Such a message gets a conversational reply instead of a
   * knowledge gap; anything shaped like a question still gets the honest gap.
   */
  public static boolean casualWithoutEvidence(String message) {
    String text = message == null ? "" : LIST_MARKER.matcher(message).replaceAll("").strip();
    if (text.isEmpty() || QUESTION_FORM.matcher(text).find()) return false;
    return WORD.matcher(text).results().count() <= 5;
  }

  private static List<String> meaningful(String text) {
    return WORD.matcher(text.toLowerCase(Locale.ROOT)).results().map(java.util.regex.MatchResult::group)
        .map(word -> word.replace('’', '\''))
        .filter(word -> !FILLER.contains(word) && !(word.length() == 1 && !Character.isDigit(word.charAt(0))))
        .toList();
  }
}
