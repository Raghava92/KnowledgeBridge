package com.knowledgebridge.query;

import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Month;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Filters read from the question itself, the way a search engine reads "pdf", "in 2025" or "latest": item types (PDF,
 * Word, spreadsheet, meeting transcript, recording, e-mail), an added-after and added-before date, and "latest", which
 * puts newer items first. Deterministic, no model call. A filter that would remove every result is ignored, so a wrong
 * guess can never empty an answer.
 */
public record QueryFilters(Set<String> types, boolean mail, Instant after, Instant before, boolean latest) {
  static final QueryFilters NONE = new QueryFilters(Set.of(), false, null, null, false);
  static final int LATEST_WINDOW = 3;

  private static final Pattern YEAR_IN = Pattern.compile("\\b(?:in|during|from)\\s+((?:19|20)\\d{2})\\b");
  private static final Pattern SINCE = Pattern.compile("\\b(?:since|after)\\s+([a-z]+)?\\s*((?:19|20)\\d{2})?\\b");
  private static final Pattern BEFORE = Pattern.compile("\\b(?:before|until|prior to)\\s+([a-z]+)?\\s*((?:19|20)\\d{2})?\\b");
  private static final Pattern LATEST = Pattern.compile("\\b(latest|newest|most recent|current|up[- ]to[- ]date)\\b");

  /** No filter applies. */
  public boolean empty() {
    return types.isEmpty() && !mail && after == null && before == null && !latest;
  }

  /** Reads the filters in {@code question}; {@code today} anchors "this year" and "last year". */
  public static QueryFilters parse(String question, LocalDate today) {
    String q = " " + question.toLowerCase(Locale.ROOT) + " ";
    Set<String> types = new java.util.HashSet<>();
    if (q.matches(".*\\b(pdf|pdfs)\\b.*")) types.add("pdf");
    if (q.matches(".*\\b(word document|docx|word file)\\b.*")) types.add("docx");
    if (q.matches(".*\\b(spreadsheet|csv|excel)\\b.*")) types.add("csv");
    if (q.matches(".*\\b(transcript|transcripts|meeting notes|call notes)\\b.*")) { types.add("vtt"); types.add("srt"); }
    if (q.matches(".*\\b(recording|recordings|recorded|video|videos|audio)\\b.*")) {
      types.addAll(Set.of("audio", "video", "vtt", "srt"));
    }
    boolean mail = q.matches(".*\\b(email|e-mail|emails|e-mails|mail|inbox|gmail|outlook)\\b.*");
    Instant after = null;
    Instant before = null;
    Matcher year = YEAR_IN.matcher(q);
    if (year.find()) {
      int y = Integer.parseInt(year.group(1));
      after = start(LocalDate.of(y, 1, 1));
      before = start(LocalDate.of(y + 1, 1, 1));
    }
    if (q.contains(" this year ")) after = start(LocalDate.of(today.getYear(), 1, 1));
    if (q.contains(" last year ")) {
      after = start(LocalDate.of(today.getYear() - 1, 1, 1));
      before = start(LocalDate.of(today.getYear(), 1, 1));
    }
    Instant since = bound(SINCE.matcher(q), today, false);
    if (since != null) after = since;
    Instant until = bound(BEFORE.matcher(q), today, true);
    if (until != null) before = until;
    return new QueryFilters(Set.copyOf(types), mail, after, before, LATEST.matcher(q).find());
  }

  private static Instant start(LocalDate day) {
    return day.atStartOfDay().toInstant(ZoneOffset.UTC);
  }

  /** "after September", "since March 2025", "before 2026": the first day of that month or year. */
  private static Instant bound(Matcher m, LocalDate today, boolean upper) {
    while (m.find()) {
      Month month = month(m.group(1));
      Integer year = m.group(2) == null ? null : Integer.parseInt(m.group(2));
      if (month == null && year == null) continue;
      int y = year != null ? year : (month.getValue() > today.getMonthValue() ? today.getYear() - 1 : today.getYear());
      LocalDate day = month == null ? LocalDate.of(upper ? y : y, 1, 1) : LocalDate.of(y, month, 1);
      if (!upper && month != null) day = day.plusMonths(1); // "after September" starts in October
      if (!upper && month == null) day = day.plusYears(1); // "after 2025" starts in 2026
      return start(day);
    }
    return null;
  }

  private static Month month(String word) {
    if (word == null) return null;
    for (Month m : Month.values()) {
      String name = m.name().toLowerCase(Locale.ROOT);
      if (word.equals(name) || (word.length() >= 3 && name.startsWith(word) && word.length() <= name.length())) return m;
    }
    return null;
  }

  private boolean keeps(Row row) {
    if (!types.isEmpty() || mail) {
      boolean typeOk = types.contains(row.type());
      boolean mailOk = mail && row.description() != null && (row.description().startsWith("Gmail") || row.description().startsWith("Outlook"));
      if (!typeOk && !mailOk) return false;
    }
    if (after != null && row.createdAt().isBefore(after)) return false;
    return before == null || row.createdAt().isBefore(before);
  }

  /**
   * Applies the filters to ranked hits. When they would leave nothing, the hits come back unfiltered (only "latest"
   * ordering is kept), so the filters only sharpen results and never hide the only answer.
   */
  public List<RetrievalService.Hit> apply(List<RetrievalService.Hit> hits) {
    if (empty() || hits.isEmpty()) return hits;
    // Matching items move to the front in their own order; the rest follow. Nothing is dropped, because a filter read
    // from words can be wrong ("on-call" is not a call recording) and must never hide the only real answer.
    List<RetrievalService.Hit> out = new ArrayList<>(hits.stream().filter(h -> keeps(h.document())).toList());
    hits.stream().filter(h -> !keeps(h.document())).forEach(out::add);
    if (latest) {
      // "Latest" reorders only the best few by date, so a new but unrelated item never jumps ahead of the answer.
      int top = Math.min(LATEST_WINDOW, out.size());
      List<RetrievalService.Hit> head = new ArrayList<>(out.subList(0, top));
      head.sort(Comparator.comparing((RetrievalService.Hit h) -> h.document().createdAt()).reversed());
      for (int i = 0; i < top; i++) out.set(i, head.get(i));
    }
    List<RetrievalService.Hit> numbered = new ArrayList<>();
    for (RetrievalService.Hit hit : out) numbered.add(new RetrievalService.Hit(numbered.size() + 1, hit.document(), hit.passages()));
    return numbered;
  }
}
