package com.knowledgebridge.query;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The model never defines what counts as evidence. A citation is accepted only when its evidence id was supplied
 * in this request and its quote is a verbatim, whitespace-normalized substring of that exact passage.
 */
public final class CitationValidator {
  public record Claimed(String evidenceId, String quote) {}

  public record Accepted(String evidenceId, String quote) {}

  private static final int MIN_QUOTE_CHARS = 8;

  private CitationValidator() {}

  public static String normalize(String text) {
    return text == null ? "" : text.replaceAll("\\s+", " ").strip();
  }

  /**
   * Comparison form: typographic quotes, dashes, ellipses and non-breaking spaces are written the plain way (case still
   * matters), so a model that "fixes" typography still passes while a changed word never does.
   */
  static String fold(String text) {
    return normalize(text.replace('\u2018', '\'').replace('\u2019', '\'').replace('\u201C', '"').replace('\u201D', '"')
        .replace('\u2013', '-').replace('\u2014', '-').replace('\u00A0', ' ').replace("\u2026", "..."));
  }

  /**
   * The quote as the evidence itself writes it: for a quote that matches only after folding typography ("it's" for
   * "it’s"), the matching span of the passage, so a stored citation is always a verbatim copy of its source.
   */
  static String exactSpan(String passage, String quote) {
    String plain = normalize(passage);
    if (plain.contains(quote)) return quote;
    StringBuilder folded = new StringBuilder();
    List<Integer> origin = new ArrayList<>();
    for (int i = 0; i < plain.length(); i++) {
      char c = plain.charAt(i);
      String f = switch (c) {
        case '‘', '’' -> "'";
        case '“', '”' -> "\"";
        case '–', '—' -> "-";
        case ' ' -> " ";
        case '…' -> "...";
        default -> String.valueOf(c);
      };
      for (int k = 0; k < f.length(); k++) {
        folded.append(f.charAt(k));
        origin.add(i);
      }
    }
    String target = fold(quote);
    int at = folded.indexOf(target);
    if (at < 0 || target.isEmpty()) return quote;
    return plain.substring(origin.get(at), origin.get(at + target.length() - 1) + 1);
  }

  /** Returns the accepted citations, or null when any citation is invalid or none were supplied. */
  public static List<Accepted> validate(List<Claimed> claimed, Map<String, String> evidenceText) {
    if (claimed == null || claimed.isEmpty()) return null;
    List<Accepted> accepted = new ArrayList<>();
    for (Claimed citation : claimed) {
      String passage = evidenceText.get(citation.evidenceId());
      String quote = normalize(citation.quote());
      if (passage == null || quote.length() < MIN_QUOTE_CHARS || !fold(passage).contains(fold(quote))) return null;
      accepted.add(new Accepted(citation.evidenceId(), exactSpan(passage, quote)));
    }
    return accepted;
  }

  /**
   * The citations that do check out, or null when none do. Used only after the strict check failed twice: one altered
   * quote among several valid ones should not throw away an answer whose other quotes are exact copies.
   */
  public static List<Accepted> validateLenient(List<Claimed> claimed, Map<String, String> evidenceText) {
    if (claimed == null || claimed.isEmpty()) return null;
    List<Accepted> accepted = new ArrayList<>();
    for (Claimed citation : claimed) {
      String passage = evidenceText.get(citation.evidenceId());
      String quote = normalize(citation.quote());
      if (passage != null && quote.length() >= MIN_QUOTE_CHARS && fold(passage).contains(fold(quote))) {
        accepted.add(new Accepted(citation.evidenceId(), exactSpan(passage, quote)));
      }
    }
    return accepted.isEmpty() ? null : accepted;
  }
}
