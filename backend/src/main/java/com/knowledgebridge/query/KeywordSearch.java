package com.knowledgebridge.query;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.FolderService;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Plain keyword search: the items whose text contains the words typed, with no AI call and no meaning-based guessing.
 * Every word is matched with English stemming ("policies" finds "policy") on the stored section pages, which also
 * carry each item's folder path, title and entity tags. "Quoted phrases" must appear as written and -word excludes an
 * item. Items holding every word come first; only when none does are the closest partial matches returned, each with
 * the words it matched, so a result is never presented as a full match when it is not. Each item brings up to two
 * excerpts with the matched words marked. Only completed, unlocked, undeleted items in the caller's readable groups
 * are considered, inside the @ scope when one is set; # entity names keep the items tagged with them (on the item or
 * on a folder above it).
 */
@Component
public class KeywordSearch {
  /** At most this many words and phrases are matched; more would only slow the query without sharpening it. */
  static final int MAX_TERMS = 12;
  /** Excluded words honoured per query. */
  static final int MAX_EXCLUDED = 6;
  /** Items returned per search. */
  static final int MAX_RESULTS = 25;
  /** Opening mark before a matched word inside an excerpt; the client renders the text up to {@link #CLOSE} as a highlight. */
  public static final String OPEN = "⟦";
  /** Closing mark after a matched word inside an excerpt. */
  public static final String CLOSE = "⟧";

  /** What the person typed, split into plain words, exact phrases and excluded words. */
  public record Parsed(List<String> words, List<String> phrases, List<String> excluded) {
    List<String> terms() {
      List<String> all = new ArrayList<>(phrases);
      all.addAll(words);
      return all;
    }
  }

  /** One matching item: its row, folder path, the terms it matched out of all terms, matching sections and excerpts. */
  public record Hit(Row row, String path, List<String> matched, int terms, int sections, List<String> excerpts) {}

  /** One ranked candidate before access checks: its id, matching sections, score and the terms it holds. */
  private record Candidate(UUID id, int sections, double score, List<String> terms) {}

  private static final Pattern PHRASE = Pattern.compile("\"([^\"]{1,200})\"");

  private final JdbcClient jdbc;
  private final AccessService access;
  private final KnowledgeRepository repository;
  private final FolderService folders;

  /** Plain wiring. */
  public KeywordSearch(JdbcClient jdbc, AccessService access, KnowledgeRepository repository, FolderService folders) {
    this.jdbc = jdbc;
    this.access = access;
    this.repository = repository;
    this.folders = folders;
  }

  /** Splits a query into "phrases", -excluded words and plain words, lower-cased, without repeats, capped. */
  public static Parsed parse(String text) {
    List<String> phrases = new ArrayList<>();
    Matcher quoted = PHRASE.matcher(text == null ? "" : text);
    StringBuilder rest = new StringBuilder();
    while (quoted.find()) {
      String phrase = quoted.group(1).strip().toLowerCase(Locale.ROOT);
      if (!phrase.isEmpty() && !phrases.contains(phrase)) phrases.add(phrase);
      quoted.appendReplacement(rest, " ");
    }
    quoted.appendTail(rest);
    Set<String> words = new LinkedHashSet<>();
    Set<String> excluded = new LinkedHashSet<>();
    for (String raw : rest.toString().toLowerCase(Locale.ROOT).split("\\s+")) {
      boolean minus = raw.startsWith("-") && raw.length() > 1;
      String word = raw.replaceAll("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "");
      if (word.isEmpty() || "or".equals(word) || "and".equals(word)) continue;
      if (minus) excluded.add(word); else words.add(word);
    }
    List<String> keptPhrases = phrases.subList(0, Math.min(phrases.size(), MAX_TERMS));
    List<String> plain = new ArrayList<>(words);
    int room = MAX_TERMS - keptPhrases.size();
    List<String> keptExcluded = new ArrayList<>(excluded);
    return new Parsed(List.copyOf(plain.subList(0, Math.min(plain.size(), room))), List.copyOf(keptPhrases),
        List.copyOf(keptExcluded.subList(0, Math.min(keptExcluded.size(), MAX_EXCLUDED))));
  }

  /** True when the full-text engine finds meaning in the term (stop words such as "the" or "what" have none). */
  private boolean meaningful(String term) {
    Integer nodes = jdbc.sql("SELECT numnode(plainto_tsquery('english', :t))").param("t", term).query(Integer.class).single();
    return nodes != null && nodes > 0;
  }

  /** The matching items, best first; empty when nothing typed carries meaning or nothing matches. */
  public List<Hit> search(KbPrincipal user, String text, SearchScope scope, List<String> entityNames) {
    Parsed parsed = parse(text);
    List<String> terms = parsed.terms().stream().filter(this::meaningful).toList();
    Set<String> groups = access.permittedSources(user);
    if (terms.isEmpty() || groups.isEmpty()) return List.of();
    List<String> excluded = parsed.excluded().stream().filter(this::meaningful).toList();
    List<Candidate> ranked = rank(terms, parsed.phrases(), excluded, groups, scope, entityNames);
    boolean anyComplete = ranked.stream().anyMatch(candidate -> candidate.terms().size() == terms.size());
    List<Candidate> kept = ranked.stream().filter(candidate -> !anyComplete || candidate.terms().size() == terms.size())
        .limit(MAX_RESULTS).toList();
    List<UUID> ids = kept.stream().map(Candidate::id).toList();
    Map<UUID, List<String>> excerpts = excerpts(ids, terms, parsed.phrases());
    Map<UUID, String> paths = folders.pathsFor(ids);
    List<Hit> hits = new ArrayList<>();
    for (Candidate candidate : kept) {
      Row row = repository.find(candidate.id()).orElse(null);
      if (row == null || !access.canRead(user, row.groupId()) || row.locked()) continue;
      hits.add(new Hit(row, paths.getOrDefault(candidate.id(), ""), candidate.terms(), terms.size(), candidate.sections(),
          excerpts.getOrDefault(candidate.id(), List.of())));
    }
    return hits;
  }

  /** The tsquery for term number {@code index}: an exact phrase for a quoted term, else all of its words. */
  private static String tsquery(String term, List<String> phrases, int index) {
    return (phrases.contains(term) ? "phraseto_tsquery" : "plainto_tsquery") + "('english', :t" + index + ")";
  }

  /** Any of the terms, as one tsquery expression. */
  private static String anyOf(List<String> terms, List<String> phrases) {
    StringBuilder any = new StringBuilder();
    for (int i = 0; i < terms.size(); i++) {
      if (i > 0) any.append(" || ");
      any.append(tsquery(terms.get(i), phrases, i));
    }
    return any.toString();
  }

  /** Items holding at least one term, ordered by how many terms they hold, then title hits, then match density. */
  private List<Candidate> rank(List<String> terms, List<String> phrases, List<String> excluded, Set<String> groups,
      SearchScope scope, List<String> entityNames) {
    String any = anyOf(terms, phrases);
    StringBuilder columns = new StringBuilder();
    for (int i = 0; i < terms.size(); i++) {
      columns.append(", max((s.search @@ ").append(tsquery(terms.get(i), phrases, i)).append(")::int) AS m").append(i);
    }
    StringBuilder filters = new StringBuilder();
    for (int i = 0; i < excluded.size(); i++) {
      filters.append(" AND NOT EXISTS (SELECT 1 FROM document_sections x WHERE x.document_id = d.id")
          .append(" AND x.search @@ plainto_tsquery('english', :x").append(i).append("))");
    }
    SearchScope.Sql limit = scope == null || scope.isEmpty() ? null : scope.sql();
    if (limit != null) filters.append(" AND ").append(limit.condition());
    Set<UUID> tagged = entityNames.isEmpty() ? Set.of() : folders.taggedWith(entityNames);
    if (!entityNames.isEmpty()) {
      filters.append(" AND (").append(tagged.isEmpty() ? "FALSE" : "d.folder_id IN (:tagged)");
      for (int i = 0; i < entityNames.size(); i++) filters.append(" OR lower(d.entities::text) LIKE :e").append(i).append(" ESCAPE '\\'");
      filters.append(")");
    }
    var statement = jdbc.sql("""
        SELECT s.document_id, count(*) AS sections,
               max(ts_rank_cd(s.search, %1$s, 32))
                 + max(CASE WHEN to_tsvector('english', d.title) @@ (%1$s) THEN 1 ELSE 0 END) AS score %2$s
          FROM document_sections s JOIN documents d ON d.id = s.document_id
         WHERE s.search @@ (%1$s) AND d.group_id IN (:g) AND d.deleted_at IS NULL AND d.status = 'completed'
           AND NOT d.locked %3$s
         GROUP BY s.document_id""".formatted(any, columns, filters)).param("g", groups);
    for (int i = 0; i < terms.size(); i++) statement = statement.param("t" + i, terms.get(i));
    for (int i = 0; i < excluded.size(); i++) statement = statement.param("x" + i, excluded.get(i));
    if (limit != null) for (Object[] param : limit.params()) statement = statement.param((String) param[0], param[1]);
    if (!tagged.isEmpty()) statement = statement.param("tagged", tagged);
    for (int i = 0; i < entityNames.size(); i++) {
      String name = entityNames.get(i).toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
      statement = statement.param("e" + i, "%" + name + "%");
    }
    List<Candidate> rows = new ArrayList<>(statement.query((rs, n) -> {
      List<String> got = new ArrayList<>();
      for (int i = 0; i < terms.size(); i++) if (rs.getInt("m" + i) == 1) got.add(terms.get(i));
      return new Candidate(rs.getObject(1, UUID.class), rs.getInt(2), rs.getDouble(3), got);
    }).list());
    rows.sort(Comparator.comparingInt((Candidate c) -> -c.terms().size()).thenComparingDouble(c -> -c.score()));
    return rows;
  }

  /** Up to two excerpts per item from its best-matching sections, with every matched word marked. */
  private Map<UUID, List<String>> excerpts(Collection<UUID> ids, List<String> terms, List<String> phrases) {
    Map<UUID, List<String>> out = new LinkedHashMap<>();
    if (ids.isEmpty()) return out;
    var statement = jdbc.sql("""
        SELECT document_id, ts_headline('english', regexp_replace(page, '^#[^\\n]*\\n+', ''), q,
                 'StartSel=%2$s, StopSel=%3$s, MaxFragments=2, MaxWords=32, MinWords=12, FragmentDelimiter=" … "') AS excerpt
          FROM (SELECT s.document_id, s.page, query.q,
                       row_number() OVER (PARTITION BY s.document_id ORDER BY ts_rank_cd(s.search, query.q, 32) DESC, s.ord) AS n
                  FROM document_sections s, (SELECT %1$s AS q) query
                 WHERE s.document_id IN (:ids) AND s.search @@ query.q) best
         WHERE n <= 2""".formatted(anyOf(terms, phrases), OPEN, CLOSE)).param("ids", ids);
    for (int i = 0; i < terms.size(); i++) statement = statement.param("t" + i, terms.get(i));
    statement.query((rs, n) -> {
      String excerpt = rs.getString(2).replaceAll("(?m)^#+\\s*", "").replaceAll("\\s+", " ").strip();
      out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(excerpt);
      return null;
    }).list();
    return out;
  }
}
