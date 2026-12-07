package com.knowledgebridge.query;

import java.util.Map;

/**
 * Response styles chosen in the chat. A tone changes only how the model words the answer and summary; it never relaxes
 * the evidence rules, and the citation quotes stay verbatim copies of the evidence.
 */
final class Tones {
  static final String DEFAULT = "balanced";

  /** Five voices, each with its own shape so they read differently. Older saved choices map to the nearest one. */
  private static final Map<String, String> INSTRUCTIONS = Map.of(
      "balanced", "Write a clear, neutral answer of moderate length: the direct answer first, then the one or two most "
          + "useful details, in two to four short sentences or a few bullets (a numbered list when the evidence gives items in order).",
      "professional", "Write in a formal business register, as for a report or a memo: a one-sentence conclusion, then "
          + "short precise paragraphs. No contractions, no slang, no exclamation marks, no emojis.",
      "detailed", "Write a thorough answer: cover every relevant point the evidence makes, with each condition, "
          + "exception and number it states. Organise it with a short intro sentence, bullet points or numbered steps "
          + "for the details, and finish with a one-line takeaway.",
      "short", "Save tokens: reply with only the direct answer in as few words as possible, for example '20 days' or 'Yes' or "
          + "'Finance team'. Use the figure and its unit only: drop filler words such as working, calendar, per year, up to, "
          + "approximately or total ('20 days', not '20 working days'; '5 unused days', not 'up to 5 unused annual leave days'). Keep "
          + "only the words needed to say what the figure is, and still cover every item the question asks for, each as a few words "
          + "separated by commas. Never write a full sentence, a preamble, an explanation, a list or an emoji, and never repeat the "
          + "question. This style overrides the sentence and list advice above.",
      "cheerful", "Be warm, upbeat and easy to read, like a friendly colleague. Open with a friendly short line, use "
          + "short sentences and plain words, and add two to four fitting emojis at natural points (for example 📅 for "
          + "dates, ✅ for confirmations, ⚠️ for conditions). End with a short helpful line. Lay it out on separate lines with a blank line between the parts: the friendly "
          + "opening line, then the answer sentence on its own line, then every condition as its own bullet line, then the closing line. Never change a fact, "
          + "number or date to sound cheerful.");

  private static final Map<String, String> LEGACY = Map.of("friendly", "cheerful", "emojify", "cheerful",
      "step-by-step", "balanced");

  private Tones() {}

  static String normalize(String tone) {
    if (tone != null && LEGACY.containsKey(tone)) return LEGACY.get(tone);
    return tone != null && INSTRUCTIONS.containsKey(tone) ? tone : DEFAULT;
  }

  /** The system prompt for a tone: the fixed evidence rules first, then the style, which cannot override them. */
  static String systemPrompt(String base, String tone) {
    return base + "\nStyle for the answer (it never changes the evidence and citation rules above, and "
        + "citation quotes must still be copied exactly): " + INSTRUCTIONS.get(normalize(tone));
  }
}
