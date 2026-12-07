package com.knowledgebridge.query;

import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * KnowledgeBridge's own sparse keyword index over stored section pages (PostgreSQL full text with a GIN index, ranked by
 * ts_rank_cd cover density). It is the second, independent retriever next to GBrain's hybrid search: exact codes such as
 * "WH-17B", IDs, names and rare terms rank here even when dense similarity blurs them, and reciprocal rank fusion
 * combines both lists. The query uses websearch_to_tsquery (quoted phrases, OR, -exclusions) and, when that finds nothing,
 * an OR of the question's words. Only completed, unlocked items in the asker's readable groups are returned.
 */
@Component
public class SparseIndex {
  private static final Logger log = LoggerFactory.getLogger(SparseIndex.class);
  static final int PER_GROUP = 20;

  private final JdbcClient jdbc;

  /** Plain wiring. */
  public SparseIndex(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** The question's words joined with OR, for the fallback query; empty when it has none. */
  static String anyWords(String question) {
    List<String> words = new ArrayList<>();
    for (String w : question.toLowerCase(java.util.Locale.ROOT).split("[^\\p{L}\\p{N}-]+")) {
      if (w.length() >= 3 && words.size() < 16) words.add(w.replace("'", ""));
    }
    return String.join(" or ", words);
  }

  /** Best keyword matches per group, highest rank first. Empty on any failure, so search falls back to GBrain alone. */
  public Map<String, List<Passage>> search(String question, Collection<String> groups) {
    if (groups.isEmpty() || question.isBlank()) return Map.of();
    try {
      Map<String, List<Passage>> out = query("websearch_to_tsquery('english', :q)", question, groups);
      if (out.isEmpty()) out = query("websearch_to_tsquery('english', :q)", anyWords(question), groups);
      return out;
    } catch (RuntimeException e) {
      log.info("Sparse search skipped: {}", e.getClass().getSimpleName());
      return Map.of();
    }
  }

  /**
   * As {@link #search(String, Collection)}, limited to the items inside {@code scope} (tagged folders and plugin sources),
   * with more matches kept per group because the scope already narrows them.
   */
  public Map<String, List<Passage>> search(String question, Collection<String> groups, SearchScope scope) {
    if (groups.isEmpty() || question.isBlank() || scope.isEmpty()) return Map.of();
    try {
      Map<String, List<Passage>> out = query("websearch_to_tsquery('english', :q)", question, groups, scope);
      if (out.isEmpty()) out = query("websearch_to_tsquery('english', :q)", anyWords(question), groups, scope);
      return out;
    } catch (RuntimeException e) {
      log.info("Scoped sparse search skipped: {}", e.getClass().getSimpleName());
      return Map.of();
    }
  }

  /** How many opening sections of each tagged item {@link #leading} reads, and how many sections it returns at most. */
  static final int LEADING_SECTIONS = 3;
  static final int LEADING_LIMIT = 48;

  /**
   * The opening sections of every item inside {@code scope}, ranked round by round: each item's first section, then each
   * item's second, and so on. A question about tagged items ("what is this about?") may share no word with them, so
   * keyword and meaning search alone can return nothing from the very items the person pointed at.
   */
  public Map<String, List<Passage>> leading(Collection<String> groups, SearchScope scope) {
    if (groups.isEmpty() || scope == null || scope.isEmpty()) return Map.of();
    try {
      SearchScope.Sql limit = scope.sql();
      var statement = jdbc.sql("""
          SELECT d.group_id, s.document_id, s.ord, s.page
            FROM document_sections s JOIN documents d ON d.id = s.document_id
           WHERE d.group_id IN (:g) AND d.deleted_at IS NULL AND d.status = 'completed' AND NOT d.locked
             AND s.ord < :sections AND %s
           ORDER BY s.ord, d.created_at DESC, d.id LIMIT :n""".formatted(limit.condition()))
          .param("g", groups).param("sections", LEADING_SECTIONS).param("n", LEADING_LIMIT);
      for (Object[] param : limit.params()) statement = statement.param((String) param[0], param[1]);
      Map<String, List<Passage>> out = new LinkedHashMap<>();
      statement.query((rs, i) -> {
        String group = rs.getString(1);
        String slug = GbrainIndex.slug(GbrainIndex.sectionId(rs.getObject(2, UUID.class).toString(), rs.getInt(3)));
        out.computeIfAbsent(group, k -> new ArrayList<>()).add(new Passage(group, slug, -3, rs.getString(4), 0.5));
        return null;
      }).list();
      return out;
    } catch (RuntimeException e) {
      log.info("Tagged items could not be read: {}", e.getClass().getSimpleName());
      return Map.of();
    }
  }

  private Map<String, List<Passage>> query(String tsquery, String text, Collection<String> groups) {
    return query(tsquery, text, groups, null);
  }

  private Map<String, List<Passage>> query(String tsquery, String text, Collection<String> groups, SearchScope scope) {
    Map<String, List<Passage>> out = new LinkedHashMap<>();
    if (text.isBlank()) return out;
    SearchScope.Sql limit = scope == null ? null : scope.sql();
    var statement = jdbc.sql("""
        SELECT group_id, document_id, ord, page, rank FROM (
          SELECT d.group_id, s.document_id, s.ord, s.page, ts_rank_cd(s.search, q) AS rank,
                 row_number() OVER (PARTITION BY d.group_id ORDER BY ts_rank_cd(s.search, q) DESC) AS n
            FROM document_sections s JOIN documents d ON d.id = s.document_id, %s AS q
           WHERE s.search @@ q AND d.group_id IN (:g) AND d.deleted_at IS NULL AND d.status = 'completed' AND NOT d.locked %s
        ) ranked WHERE n <= :per ORDER BY group_id, rank DESC""".formatted(tsquery, limit == null ? "" : "AND " + limit.condition()))
        .param("q", text).param("g", groups).param("per", limit == null ? PER_GROUP : PER_GROUP * 2);
    if (limit != null) for (Object[] param : limit.params()) statement = statement.param((String) param[0], param[1]);
    statement.query((rs, i) -> {
          String group = rs.getString(1);
          String slug = GbrainIndex.slug(GbrainIndex.sectionId(rs.getObject(2, UUID.class).toString(), rs.getInt(3)));
          out.computeIfAbsent(group, k -> new ArrayList<>()).add(new Passage(group, slug, -2, rs.getString(4), Math.min(1, rs.getDouble(5))));
          return null;
        }).list();
    return out;
  }
}
