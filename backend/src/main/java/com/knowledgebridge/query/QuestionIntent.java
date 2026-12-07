package com.knowledgebridge.query;

import java.util.Locale;
import java.util.regex.Pattern;

/** What a question asks for, read from its wording alone: no model call, so it costs nothing on the answer path. */
final class QuestionIntent {
  private QuestionIntent() {}

  /** The kind of answer a question expects; two questions that expect different kinds are never the same question. */
  enum Ask {
    PERSON, TIME, PLACE, REASON, QUANTITY, METHOD, POLAR, THING,
    /** No question word at all ("Annual leave days per employee?"): it can stand for any of the others. */
    OPEN;

    /** True when two questions may expect the same kind of answer. */
    boolean compatible(Ask other) {
      return this == other || this == OPEN || other == OPEN;
    }
  }

  private static final int FLAGS = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
  private static final String SUBJECT = "(?:this|that|it|these|those)(?:\\s+(?:one|files?|folders?|documents?|docs?|items?|"
      + "project|page|video|recording|meeting|call|plugin|source|report|policy|thing|channel|space|repo|repository))?";
  private static final String NAMED = "the\\s+[\\p{L}\\p{N}\\s'-]{1,60}?";

  private static final Pattern OVERVIEW = Pattern.compile(String.join("|",
      "\\b(?:summar(?:y|ise|ize|ised|ized|ising|izing)|overview|outline|recap|synopsis|tl;?dr|gist)\\b",
      "\\b(?:key|main)\\s+(?:points|ideas|topics|takeaways|facts|themes)\\b",
      "\\bwhat(?:'s|\\s+is|\\s+are|\\s+was|\\s+were)?\\s+" + SUBJECT + "\\s+(?:all\\s+)?(?:about|for|covering)\\b",
      "\\bwhat\\s+(?:is|are|was)\\s+" + NAMED + "\\s+about\\b",
      "\\bwhat\\s+(?:does|do|did)\\s+(?:" + SUBJECT + "|" + NAMED + ")\\s+"
          + "(?:say|cover|contain|describe|discuss|explain|include|mention)\\b",
      "\\bwhat\\s+(?:is|are)\\s+" + SUBJECT + "\\s*\\??\\s*$",
      "\\bwhat\\s+" + SUBJECT + "\\s+(?:is|are|was|does|do|covers?|contains?|says?|means?)\\b",
      "^\\s*(?:please\\s+)?(?:tell\\s+me\\s+(?:about|more\\s+about)|describe|explain|introduce|walk\\s+me\\s+through|"
          + "give\\s+me\\s+an?\\s+(?:overview|summary|idea))\\b",
      "\\babout\\s+(?:this|these|it)\\s*\\??\\s*$"), FLAGS);

  /** Words that only say "give me an overview"; what is left is the subject, for keyword search. */
  private static final Pattern OVERVIEW_WORDS = Pattern.compile("\\b(?:summar(?:y|ise|ize)|overview|outline|recap|synopsis|gist|"
      + "tl;?dr|key|main|points|ideas|topics|takeaways|what|whats|what's|is|are|was|does|do|did|say|says|cover|covers|contain|"
      + "contains|describe|discuss|explain|tell|me|more|about|give|an|a|the|please|of|this|that|it|these|those|one|all|for|"
      + "walk|through|introduce)\\b", FLAGS);

  /** True when the question asks what something is about or for a summary of it, rather than for one fact. */
  static boolean overview(String question) {
    return question != null && OVERVIEW.matcher(question).find();
  }

  /** The question without its overview words ("Summarize the Support Portal project" to "Support Portal project"). */
  static String topic(String question) {
    if (question == null) return "";
    return OVERVIEW_WORDS.matcher(question).replaceAll(" ").replaceAll("[?!.,;:]+", " ").replaceAll("\\s+", " ").strip();
  }

  private static final Pattern PERSON = Pattern.compile("^\\s*(?:who|whom|whose)\\b"
      + "|\\bwho\\s+(?:is|are|was|approves|owns|signs|leads|runs|handles|decides)\\b"
      + "|\\b(?:which|what)\\s+(?:person|people|team|manager|owner|role|department)\\b", FLAGS);
  private static final Pattern TIME = Pattern.compile("\\b(?:when|what\\s+time|what\\s+date|what\\s+day|by\\s+what\\s+time|"
      + "by\\s+when|which\\s+(?:day|date|month|year)|how\\s+soon|until\\s+when|deadline)\\b", FLAGS);
  private static final Pattern PLACE = Pattern.compile("\\bwhere\\b", FLAGS);
  private static final Pattern REASON = Pattern.compile("\\bwhy\\b|\\bwhat\\s+(?:is|was)\\s+the\\s+reason\\b", FLAGS);
  private static final Pattern QUANTITY = Pattern.compile("\\bhow\\s+(?:many|much|long|often|far|big|large|old|fast|quickly)\\b"
      + "|\\bwhat\\s+(?:is|are)\\s+the\\s+(?:number|amount|limit|price|cost|size|duration|percentage|rate)\\b", FLAGS);
  private static final Pattern METHOD = Pattern.compile("^\\s*how\\b|\\bhow\\s+(?:do|does|can|should|to)\\b", FLAGS);
  private static final Pattern POLAR = Pattern.compile("^\\s*(?:is|are|was|were|do|does|did|can|could|will|would|should|has|"
      + "have|had|may|must|am|isn't|aren't|doesn't|don't|can't)\\b", FLAGS);

  private static final Pattern QUESTION_WORD = Pattern.compile("\\b(?:what|which|whats|what's)\\b", FLAGS);

  /** The kind of answer the question expects, checked in order from the most to the least specific wording. */
  static Ask ask(String question) {
    String q = question == null ? "" : question.toLowerCase(Locale.ROOT);
    if (PERSON.matcher(q).find()) return Ask.PERSON;
    if (TIME.matcher(q).find()) return Ask.TIME;
    if (PLACE.matcher(q).find()) return Ask.PLACE;
    if (REASON.matcher(q).find()) return Ask.REASON;
    if (QUANTITY.matcher(q).find()) return Ask.QUANTITY;
    if (METHOD.matcher(q).find()) return Ask.METHOD;
    if (POLAR.matcher(q).find()) return Ask.POLAR;
    return QUESTION_WORD.matcher(q).find() ? Ask.THING : Ask.OPEN;
  }
}
