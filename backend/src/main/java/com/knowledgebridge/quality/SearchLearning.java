package com.knowledgebridge.quality;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Learning from how people use search: feedback on answers (helpful, not helpful, citation opened) and the company's own
 * synonym list. Synonyms turn a question into extra wordings ("How much PTO do I get?" is also searched as "How much
 * annual leave do I get?"). Questions are stored only with feedback a person chose to give; administrators review the
 * misses and add them to the evaluation gold set.
 */
@Service
public class SearchLearning {
  /** One feedback entry as administrators see it. */
  public record Feedback(long id, String question, String kind, String documentId, String comment, String createdAt) {}

  /** A synonym pair. */
  public record Synonym(String term, String expansion) {}

  static final java.util.Set<String> KINDS = java.util.Set.of("helpful", "not_helpful", "citation_open");
  static final int MAX_EXPANSIONS = 2;

  private final JdbcClient jdbc;
  private final AuditService audit;
  private final AtomicReference<List<Synonym>> synonyms = new AtomicReference<>();

  /** Plain wiring. */
  public SearchLearning(JdbcClient jdbc, AuditService audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  /** Records one piece of feedback. Rejects unknown kinds and over-long text. */
  public void feedback(KbPrincipal user, String question, String kind, String documentId, String comment) {
    if (!KINDS.contains(kind)) throw new IllegalArgumentException("kind");
    String q = question == null ? "" : question.strip();
    if (q.isEmpty() || q.length() > 2000) throw new IllegalArgumentException("question");
    if (comment != null && comment.length() > 1000) throw new IllegalArgumentException("comment");
    UUID doc = null;
    if (documentId != null && !documentId.isBlank()) {
      try {
        doc = UUID.fromString(documentId);
      } catch (IllegalArgumentException e) {
        throw new IllegalArgumentException("documentId");
      }
      if (jdbc.sql("SELECT count(*) FROM documents WHERE id = :d").param("d", doc).query(Long.class).single() == 0) doc = null;
    }
    jdbc.sql("INSERT INTO search_feedback(user_id, question, kind, document_id, comment) VALUES (:u, :q, :k, :d, :c)")
        .param("u", user.id()).param("q", q).param("k", kind).param("d", doc).param("c", comment == null || comment.isBlank() ? null : comment.strip())
        .update();
  }

  /** The latest feedback of one kind (administrators), newest first. */
  public List<Feedback> recent(String kind, int limit) {
    if (!KINDS.contains(kind)) throw new IllegalArgumentException("kind");
    return jdbc.sql("""
        SELECT id, question, kind, document_id::text, comment, created_at FROM search_feedback WHERE kind = :k
         ORDER BY created_at DESC LIMIT :n""").param("k", kind).param("n", Math.max(1, Math.min(500, limit)))
        .query((rs, i) -> new Feedback(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6)))
        .list();
  }

  /** Counts per kind, for the admin panel. */
  public Map<String, Long> counts() {
    Map<String, Long> out = new java.util.LinkedHashMap<>();
    for (String kind : KINDS) out.put(kind, 0L);
    jdbc.sql("SELECT kind, count(*) FROM search_feedback GROUP BY kind").query((rs, i) -> out.put(rs.getString(1), rs.getLong(2))).list();
    return out;
  }

  /** The synonym list, cached until it changes. */
  public List<Synonym> synonyms() {
    List<Synonym> list = synonyms.get();
    if (list == null) {
      list = jdbc.sql("SELECT term, expansion FROM search_synonyms ORDER BY term").query((rs, i) -> new Synonym(rs.getString(1), rs.getString(2))).list();
      synonyms.set(list);
    }
    return list;
  }

  /** Adds or replaces a synonym (administrators). */
  public void saveSynonym(KbPrincipal admin, String term, String expansion) {
    String t = term == null ? "" : term.strip();
    String e = expansion == null ? "" : expansion.strip();
    if (t.length() < 2 || t.length() > 60) throw new IllegalArgumentException("term");
    if (e.length() < 2 || e.length() > 200) throw new IllegalArgumentException("expansion");
    jdbc.sql("INSERT INTO search_synonyms(term, expansion) VALUES (:t, :e) ON CONFLICT (term) DO UPDATE SET expansion = EXCLUDED.expansion, created_at = now()")
        .param("t", t).param("e", e).update();
    synonyms.set(null);
    audit.record(admin.id(), "search.synonym.save", t, e);
  }

  /** Removes a synonym (administrators). */
  public void removeSynonym(KbPrincipal admin, String term) {
    if (jdbc.sql("DELETE FROM search_synonyms WHERE term = :t").param("t", term).update() > 0) audit.record(admin.id(), "search.synonym.remove", term, null);
    synonyms.set(null);
  }

  /** The question with known terms replaced by their meaning; at most two extra wordings, none when nothing matches. */
  public List<String> expansions(String question) {
    List<String> out = new ArrayList<>();
    for (Synonym s : synonyms()) {
      if (out.size() >= MAX_EXPANSIONS) break;
      Pattern word = Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(s.term()) + "(?![\\p{L}\\p{N}])", Pattern.CASE_INSENSITIVE);
      if (word.matcher(question).find()) {
        String expanded = word.matcher(question).replaceAll(java.util.regex.Matcher.quoteReplacement(s.expansion()));
        if (!expanded.toLowerCase(Locale.ROOT).equals(question.toLowerCase(Locale.ROOT))) out.add(expanded);
      }
    }
    return out;
  }
}
