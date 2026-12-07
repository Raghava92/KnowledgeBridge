package com.knowledgebridge.query;

import com.knowledgebridge.query.QueryController.Citation;
import com.knowledgebridge.query.QueryController.Result;
import com.knowledgebridge.query.RetrievalService.Hit;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Decides whether a saved answer may answer a differently worded question. Two questions can share most of their words and
 * still need different answers ("chat support on the Team plan" and "... on the Starter plan"), so a saved answer is reused
 * only when both checks pass:
 *
 * <ol>
 *   <li>{@link #sameQuestion}: the wording asks the same thing. Pure string work, well under a millisecond.</li>
 *   <li>{@link #sameEvidence}: the new question's own search finds the very passages the saved answer quotes, with a cited
 *       item first. One search, a few hundred milliseconds, against several seconds for a new answer.</li>
 * </ol>
 */
final class CacheVerifier {
  private CacheVerifier() {}

  private static final Pattern NUMBER = Pattern.compile("\\d+(?:[.,:/]\\d+)*");
  private static final Set<String> NEGATION = Set.of("not", "no", "never", "without", "except", "excluding", "cannot", "nor",
      "none", "nobody", "nothing", "neither");
  /** Words that flip or narrow what is asked; two questions that differ in one of them are different questions. */
  private static final Set<String> CONTRAST = Set.of("before", "after", "first", "last", "minimum", "min", "maximum", "max",
      "more", "less", "fewer", "most", "least", "old", "older", "oldest", "new", "newer", "newest", "latest", "earliest",
      "previous", "next", "current", "start", "end", "increase", "decrease", "higher", "highest", "lower", "lowest", "above",
      "below", "over", "under", "inside", "outside", "internal", "external", "paid", "unpaid", "free", "daily", "weekly",
      "monthly", "quarterly", "yearly", "hourly", "full", "part", "partial", "remote", "onsite", "urgent", "manager",
      "contractor", "intern", "senior", "junior");
  /**
   * Words for whoever asks and light verbs: "how much leave do employees get" and "how much leave can I take" ask the same,
   * so these never count as a difference, even though the answer uses them.
   */
  private static final Set<String> GENERIC = ResponseCache.terms("employee employees staff worker workers person people someone "
      + "anyone everyone user users member members colleague colleagues team-member get gets receive receives have has take "
      + "takes allow allowed allows entitled entitlement give given offer offered provide provided eligible available apply "
      + "applies use used grant granted per each every");
  /** The least share of key terms two questions must have in common, on top of every other check. */
  static final double FLOOR = 0.4;

  /**
   * True when {@code asked} asks what {@code saved} asked, judged against the saved {@code answer}. A word that only one of
   * the questions uses is harmless wording unless the answer or its quotes use it (then it carries meaning, as "Team"
   * does in "Team has chat support within 4 business hours"), it names something (a capitalised name or code), or it is a
   * number, a negation or a word such as "before", "maximum" or "newer". The two questions must also expect the same kind
   * of answer (a person, a time, a quantity, yes or no...).
   */
  static boolean sameQuestion(String asked, String saved, Result answer) {
    if (asked == null || saved == null || asked.isBlank() || saved.isBlank()) return false;
    if (ResponseCache.normalize(asked).equals(ResponseCache.normalize(saved))) return true;
    if (!QuestionIntent.ask(asked).compatible(QuestionIntent.ask(saved))) return false;
    if (QuestionIntent.overview(asked) != QuestionIntent.overview(saved)) return false;
    if (!numbers(asked).equals(numbers(saved))) return false;
    if (!marked(asked, NEGATION).equals(marked(saved, NEGATION))) return false;
    if (!marked(asked, CONTRAST).equals(marked(saved, CONTRAST))) return false;
    Set<String> a = new HashSet<>(ResponseCache.terms(asked));
    Set<String> b = new HashSet<>(ResponseCache.terms(saved));
    a.removeAll(GENERIC);
    b.removeAll(GENERIC);
    if (ResponseCache.similarity(a, b) < FLOOR) return false;
    Set<String> differing = new HashSet<>(a);
    differing.addAll(b);
    Set<String> shared = new HashSet<>(a);
    shared.retainAll(b);
    differing.removeAll(shared);
    if (differing.isEmpty()) return true;
    Set<String> meaning = answerTerms(answer);
    meaning.addAll(names(asked));
    meaning.addAll(names(saved));
    return differing.stream().noneMatch(meaning::contains);
  }

  /**
   * True when the new question's search ({@code hits}) puts a cited item first and finds every saved quote, word for word,
   * in a passage of its cited item among the top five. Same evidence means the checked answer still holds.
   */
  static boolean sameEvidence(Result answer, List<Hit> hits) {
    if (hits == null || hits.isEmpty() || answer == null || answer.citations() == null || answer.citations().isEmpty()) return false;
    List<Hit> top = hits.subList(0, Math.min(5, hits.size()));
    Set<String> cited = new HashSet<>();
    for (Citation citation : answer.citations()) cited.add(citation.sourceId());
    if (!cited.contains(top.get(0).document().id().toString())) return false;
    for (Citation citation : answer.citations()) {
      String quote = flat(citation.snippet());
      if (quote.isEmpty()) return false;
      boolean found = top.stream().filter(hit -> hit.document().id().toString().equals(citation.sourceId()))
          .flatMap(hit -> hit.passages().stream()).anyMatch(passage -> flat(passage.text()).contains(quote));
      if (!found) return false;
    }
    return true;
  }

  private static String flat(String text) {
    return text == null ? "" : CitationValidator.fold(text).toLowerCase(Locale.ROOT);
  }

  private static Set<String> numbers(String text) {
    Set<String> out = new HashSet<>();
    Matcher m = NUMBER.matcher(text);
    while (m.find()) out.add(m.group());
    return out;
  }

  private static Set<String> words(String text) {
    Set<String> out = new HashSet<>();
    for (String word : text.toLowerCase(Locale.ROOT).replace('\u2019', '\'').split("[^\\p{L}\\p{N}']+")) {
      if (word.isEmpty()) continue;
      out.add(word.endsWith("n't") ? "not" : word);
    }
    return out;
  }

  private static Set<String> marked(String text, Set<String> vocabulary) {
    Set<String> out = words(text);
    out.retainAll(vocabulary);
    if (out.remove("min")) out.add("minimum");
    if (out.remove("max")) out.add("maximum");
    return out;
  }

  /** The key terms of capitalised words after the first word, and of codes in capitals ("PTO", "WH-17B"). */
  private static Set<String> names(String question) {
    Set<String> out = new HashSet<>();
    String[] tokens = question.strip().split("\\s+");
    for (int i = 0; i < tokens.length; i++) {
      String token = tokens[i].replaceAll("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "");
      if (token.length() < 2) continue;
      boolean code = token.equals(token.toUpperCase(Locale.ROOT)) && token.chars().anyMatch(Character::isLetter);
      if ((i > 0 && Character.isUpperCase(token.charAt(0))) || code) out.addAll(ResponseCache.terms(token));
    }
    return out;
  }

  private static Set<String> answerTerms(Result answer) {
    Set<String> out = new HashSet<>();
    if (answer == null) return out;
    if (answer.answer() != null) out.addAll(ResponseCache.terms(answer.answer()));
    if (answer.citations() != null) for (Citation citation : answer.citations()) out.addAll(ResponseCache.terms(citation.snippet()));
    return out;
  }
}
