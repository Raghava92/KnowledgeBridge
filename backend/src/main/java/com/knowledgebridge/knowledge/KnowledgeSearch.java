package com.knowledgebridge.knowledge;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Paged full-text search of the library inside PostgreSQL, so a large library is never sent to the browser to be filtered.
 * Words are matched in titles and text (web-search syntax: quotes for phrases, a minus to exclude, "or"), ranked, and each
 * hit carries a short excerpt in which the matched words are wrapped in {@link #MARK_START} and {@link #MARK_END}. With no
 * words it pages through the newest documents. Only the asker's groups are searched; locked items only for administrators.
 *
 * <p>Extension point: for libraries beyond a few million documents, replace the SQL here with OpenSearch or a vector store;
 * the {@link Page} contract and the endpoint stay the same.
 */
@Service
public class KnowledgeSearch {
  /** Private-use characters around each matched word in an excerpt; never part of normal text. */
  public static final String MARK_START = "";
  /** Closes {@link #MARK_START}. */
  public static final String MARK_END = "";
  /** Largest page the endpoint serves. */
  public static final int MAX_SIZE = 100;
  /** Deepest offset served; beyond this a narrower search is the answer. */
  public static final int MAX_OFFSET = 10_000;

  /** One match: what the library row shows, plus the excerpt. */
  public record Hit(String id, String title, String type, String accessGroup, String createdAt, String excerpt) {}

  /** One page of matches and how many there are in all. */
  public record Page(long total, int page, int size, List<Hit> items) {}

  private static final String TEXT = "coalesce(d.title, '') || ' ' || left(coalesce(d.markdown, ''), 200000)";
  private static final String OPTIONS = "StartSel=" + MARK_START + ", StopSel=" + MARK_END
      + ", MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter=\" … \"";

  private final JdbcClient jdbc;

  public KnowledgeSearch(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** {@code page} counts from 0; {@code size} is 1 to {@link #MAX_SIZE}. */
  public Page search(Collection<String> groups, boolean admin, String text, int page, int size) {
    int pageSize = Math.max(1, Math.min(MAX_SIZE, size));
    int offset = Math.max(0, page) * pageSize;
    if (groups.isEmpty() || offset > MAX_OFFSET) return new Page(0, Math.max(0, page), pageSize, List.of());
    String query = text == null ? "" : text.strip();
    if (query.length() > 300) query = query.substring(0, 300);
    boolean matching = !query.isEmpty();
    String terms = matching ? ", websearch_to_tsquery('simple', :query) q" : "";
    // The page is chosen first; the costly excerpt is then built for its rows only.
    String sql = "WITH page AS (SELECT d.id, " + (matching ? "ts_rank(to_tsvector('simple', " + TEXT + "), q)" : "0")
        + " AS score, count(*) OVER () AS total FROM documents d" + terms
        + " WHERE d.deleted_at IS NULL AND d.group_id IN (:groups)" + (admin ? "" : " AND NOT d.locked")
        + (matching ? " AND to_tsvector('simple', " + TEXT + ") @@ q" : "")
        + " ORDER BY score DESC, d.created_at DESC, d.id LIMIT :limit OFFSET :offset)"
        + " SELECT d.id, d.title, d.type, d.group_id, d.created_at, page.total, "
        + (matching ? "ts_headline('simple', left(coalesce(d.markdown, ''), 200000), q, :options)"
            : "left(coalesce(nullif(d.description, ''), d.markdown, ''), 240)")
        + " AS excerpt FROM page JOIN documents d ON d.id = page.id" + terms
        + " ORDER BY page.score DESC, d.created_at DESC, d.id";
    long[] total = {0};
    var statement = jdbc.sql(sql).param("groups", groups).param("limit", pageSize).param("offset", offset);
    if (matching) statement = statement.param("query", query).param("options", OPTIONS);
    List<Hit> items = statement.query((rs, i) -> {
      total[0] = rs.getLong("total");
      return new Hit(rs.getString("id"), rs.getString("title"), rs.getString("type"), rs.getString("group_id"),
          rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(), rs.getString("excerpt"));
    }).list();
    return new Page(total[0], Math.max(0, page), pageSize, items);
  }
}
