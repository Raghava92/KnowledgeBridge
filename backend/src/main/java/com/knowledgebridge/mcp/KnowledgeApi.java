package com.knowledgebridge.mcp;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.query.AnswerService;
import com.knowledgebridge.query.QueryController;
import com.knowledgebridge.query.RetrievalService;
import com.knowledgebridge.query.UsageRepository;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * What machine clients can do with the knowledge base, shared by the public REST API ({@code /api/v1}) and the MCP server:
 * search, read one item, ask a question for a cited answer, and list folders. Every call runs as the token's owner, so a
 * client never sees more than that person sees in the app, and every call is audited. Each owner may make at most
 * {@link #PER_MINUTE} calls a minute.
 */
@Service
public class KnowledgeApi {
  public static final int MAX_RESULTS = 10;
  public static final int MAX_ITEM_CHARS = 200_000;
  public static final int PER_MINUTE = 60;

  /** Too many calls this minute; the caller should wait {@code retryAfterSeconds}. */
  public static class RateLimited extends RuntimeException {
    public final long retryAfterSeconds;

    public RateLimited(long retryAfterSeconds) {
      super("rate-limited", null, false, false);
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }

  /** One search hit: the item and its best passages. */
  public record SearchHit(String id, String title, String folder, List<String> passages) {}

  /** One cited quote of an answer. */
  public record Citation(String itemId, String title, String quote, String locator) {}

  /** A cited answer, or {@code kind} "gap" (the knowledge base does not answer it) or "reply" (conversation). */
  public record Answer(String kind, String answer, List<Citation> citations) {}

  /** A folder holding items the caller can read. */
  public record FolderView(String id, String name, String parentId, int items) {}

  private final RetrievalService retrieval;
  private final KnowledgeRepository documents;
  private final AccessService access;
  private final AuditService audit;
  private final AnswerService answers;
  private final UsageRepository usage;
  private final JdbcClient jdbc;
  private final Map<Long, ConcurrentLinkedDeque<Long>> calls = new ConcurrentHashMap<>();

  /** Plain wiring. */
  public KnowledgeApi(RetrievalService retrieval, KnowledgeRepository documents, AccessService access, AuditService audit,
      AnswerService answers, UsageRepository usage, JdbcClient jdbc) {
    this.retrieval = retrieval;
    this.documents = documents;
    this.access = access;
    this.audit = audit;
    this.answers = answers;
    this.usage = usage;
    this.jdbc = jdbc;
  }

  /** Counts one call for {@code user}; throws {@link RateLimited} past {@link #PER_MINUTE} calls in the last minute. */
  public void admit(KbPrincipal user) {
    long now = System.currentTimeMillis();
    ConcurrentLinkedDeque<Long> recent = calls.computeIfAbsent(user.id(), id -> new ConcurrentLinkedDeque<>());
    synchronized (recent) {
      while (!recent.isEmpty() && recent.peekFirst() < now - 60_000) recent.pollFirst();
      if (recent.size() >= PER_MINUTE) throw new RateLimited(Math.max(1, (recent.peekFirst() + 60_000 - now) / 1000));
      recent.addLast(now);
    }
  }

  /** Passages that answer {@code query}, best first. Rejects a blank query or one over 2,000 characters. */
  public List<SearchHit> search(KbPrincipal user, String query, int limit) {
    String q = query == null ? "" : query.strip();
    if (q.isEmpty() || q.length() > 2000) throw new IllegalArgumentException("query");
    List<RetrievalService.Hit> hits = retrieval.search(user, q).stream().limit(Math.max(1, Math.min(MAX_RESULTS, limit))).toList();
    audit.record(user.id(), "api.search", null, hits.size() + " hit(s)");
    return hits.stream().map(hit -> new SearchHit(hit.document().id().toString(), hit.document().title(), null,
        hit.passages().stream().limit(3).map(passage -> passage.text().strip()).toList())).toList();
  }

  /** One item's title and Markdown, when the caller may read it. */
  public Optional<Map<String, Object>> item(KbPrincipal user, UUID id) {
    var row = documents.find(id).filter(r -> access.canRead(user, r.groupId()) && (user.isAdmin() || !r.locked()));
    audit.record(user.id(), "api.item", id.toString(), row.isPresent() ? "read" : "not found");
    return row.map(r -> {
      String markdown = r.markdown() == null ? "" : r.markdown();
      boolean cut = markdown.length() > MAX_ITEM_CHARS;
      Map<String, Object> out = new LinkedHashMap<>();
      out.put("id", r.id().toString());
      out.put("title", r.title());
      out.put("markdown", cut ? markdown.substring(0, MAX_ITEM_CHARS) : markdown);
      out.put("truncated", cut);
      return out;
    });
  }

  /** A cited answer from the default model, as in the app (same retrieval, checks and cache), recorded in Analytics. */
  public Answer ask(KbPrincipal user, String question) {
    String q = question == null ? "" : question.strip();
    if (q.isEmpty() || q.length() > 4000) throw new IllegalArgumentException("question");
    long started = System.currentTimeMillis();
    AnswerService.Outcome outcome = answers.answer(user, q, UUID.randomUUID().toString(), null);
    QueryController.Result result = outcome.result();
    usage.recordCall(user.id(), "api-answer", outcome.model(), outcome.promptTokens(), outcome.completionTokens(),
        outcome.cachedTokens(), System.currentTimeMillis() - started, result.kind(), outcome.cost());
    audit.record(user.id(), "api.ask", null, result.kind());
    Map<String, String> titles = new LinkedHashMap<>();
    if (result.sources() != null) for (var source : result.sources()) titles.put(source.id(), source.title());
    List<Citation> cited = new ArrayList<>();
    if (result.citations() != null) {
      for (var citation : result.citations()) {
        cited.add(new Citation(citation.sourceId(), titles.getOrDefault(citation.sourceId(), ""), citation.snippet(), citation.locator()));
      }
    }
    String text = result.answer() != null ? result.answer() : result.message();
    return new Answer(result.kind(), text == null ? "" : text, cited);
  }

  /** Folders that hold at least one item the caller can read, with how many. */
  public List<FolderView> folders(KbPrincipal user) {
    String readable = user.isAdmin() ? "TRUE"
        : "(d.group_id = 'kb-all' OR d.group_id IN (SELECT group_id FROM group_members WHERE user_id = :u))";
    audit.record(user.id(), "api.folders", null, null);
    return jdbc.sql("""
        SELECT f.id, f.name, f.parent_id, count(d.id) AS items FROM knowledge_folders f
          JOIN documents d ON d.folder_id = f.id AND d.deleted_at IS NULL AND """ + readable + """
         GROUP BY f.id, f.name, f.parent_id ORDER BY lower(f.name) LIMIT 500""")
        .param("u", user.id())
        .query((rs, i) -> new FolderView(rs.getString("id"), rs.getString("name"), rs.getString("parent_id"), rs.getInt("items"))).list();
  }
}
