package com.knowledgebridge.reports;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

/**
 * Answer-issue reports. Anyone signed in can report an answer they received; they see only their own reports.
 * Administrators see all of them and record a review. A report is a concern for a person to read, never an
 * automatic judgement, and reporting the same answer twice while the first report is open returns the first.
 */
@Service
public class ChatReportService {
  static final int CAPACITY = 5000;
  private static final Set<String> CATEGORIES = Set.of("incorrect-answer", "unsupported-citation", "outdated-information", "other");
  private static final Set<String> REVIEW_STATUSES = Set.of("investigating", "confirmed", "resolved", "dismissed");

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record View(String id, String turnId, String requestId, String modelId, String category, String question,
      String response, String comment, String submittedAt, String submittedBy, String submittedByName, String status,
      String resolution, String reviewedAt, String reviewedBy) {}

  public record Input(String turnId, String requestId, String modelId, String category, String question, String response,
      String comment) {}

  private static final String SELECT = """
      SELECT id, turn_id, request_id, model_id, category, question, response, comment, submitted_at,
             COALESCE(submitted_by::text, 'deleted') AS submitter, submitted_by_name, status, resolution,
             reviewed_at, reviewed_by::text AS reviewer FROM chat_reports""";

  private final JdbcClient jdbc;
  private final AuditService audit;

  public ChatReportService(JdbcClient jdbc, AuditService audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  private static View map(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    OffsetDateTime reviewed = rs.getObject("reviewed_at", OffsetDateTime.class);
    return new View(rs.getObject("id", UUID.class).toString(), rs.getString("turn_id"), rs.getString("request_id"),
        rs.getString("model_id"), rs.getString("category"), rs.getString("question"), rs.getString("response"),
        rs.getString("comment"), rs.getObject("submitted_at", OffsetDateTime.class).toInstant().toString(),
        rs.getString("submitter"), rs.getString("submitted_by_name"), rs.getString("status"), rs.getString("resolution"),
        reviewed == null ? null : reviewed.toInstant().toString(), rs.getString("reviewer"));
  }

  public List<View> list(KbPrincipal user) {
    if (user.isAdmin()) return jdbc.sql(SELECT + " ORDER BY submitted_at DESC LIMIT " + CAPACITY).query(ChatReportService::map).list();
    return jdbc.sql(SELECT + " WHERE submitted_by = :u ORDER BY submitted_at DESC LIMIT " + CAPACITY).param("u", user.id())
        .query(ChatReportService::map).list();
  }

  private static String bounded(String value, int max, boolean required) {
    String v = value == null ? "" : value.strip();
    if ((required && v.isEmpty()) || v.length() > max) throw new IllegalArgumentException("report");
    return v.isEmpty() ? null : v;
  }

  public View submit(KbPrincipal user, Input in) {
    if (in.category() == null || !CATEGORIES.contains(in.category())) throw new IllegalArgumentException("report");
    String turn = bounded(in.turnId(), 200, true);
    View prior = jdbc.sql(SELECT + " WHERE turn_id = :t AND submitted_by = :u AND status = 'open'")
        .param("t", turn).param("u", user.id()).query(ChatReportService::map).optional().orElse(null);
    if (prior != null) return prior;
    if (jdbc.sql("SELECT count(*) FROM chat_reports").query(Long.class).single() >= CAPACITY) throw new Rejected("report-capacity");
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        INSERT INTO chat_reports(id, turn_id, request_id, model_id, category, question, response, comment, submitted_by, submitted_by_name)
        VALUES (:id, :t, :r, :m, :c, :q, :resp, :comment, :u, :n)""")
        .param("id", id).param("t", turn).param("r", bounded(in.requestId(), 200, false)).param("m", bounded(in.modelId(), 200, false))
        .param("c", in.category()).param("q", bounded(in.question() == null ? null : in.question(), 20_000, false))
        .param("resp", bounded(in.response() == null ? null : in.response(), 100_000, false))
        .param("comment", bounded(in.comment(), 2000, true)).param("u", user.id()).param("n", user.name()).update();
    return jdbc.sql(SELECT + " WHERE id = :id").param("id", id).query(ChatReportService::map).single();
  }

  public View review(KbPrincipal admin, String rawId, String status, String resolution) {
    if (!admin.isAdmin()) throw new AccessDeniedException("Admin role required");
    UUID id;
    try {
      id = UUID.fromString(rawId);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
    if (status == null || !REVIEW_STATUSES.contains(status)) throw new IllegalArgumentException("report");
    String text = bounded(resolution, 2000, true);
    if (jdbc.sql("SELECT count(*) FROM chat_reports WHERE id = :id").param("id", id).query(Long.class).single() == 0) throw new NotFoundException();
    jdbc.sql("UPDATE chat_reports SET status = :s, resolution = :r, reviewed_by = :u, reviewed_at = now() WHERE id = :id")
        .param("s", status).param("r", text).param("u", admin.id()).param("id", id).update();
    audit.record(admin.id(), "report.review", id.toString(), status);
    return jdbc.sql(SELECT + " WHERE id = :id").param("id", id).query(ChatReportService::map).single();
  }
}
