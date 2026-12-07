package com.knowledgebridge.productivity;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.web.NotFoundException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

/**
 * Collections (private to their owner), source reviews and knowledge requests. Rules mirror the frontend contract:
 * a source is only usable here if the caller may read it; reviews are written by an admin or the assigned owner;
 * requests are visible to admins, their creator and their assignee, and updated by the assignee or an admin.
 */
@Service
public class ProductivityService {
  private static final java.util.Set<String> STATUSES = java.util.Set.of("open", "in-progress", "resolved");

  public record Person(String id, String name) {}

  public record Related(String id, String title, String type, String owner, String createdAt) {}


  public record Review(String sourceId, String ownerId, String dueAt, boolean outdated, String lastReviewedAt, String reviewedBy) {}

  public record RequestView(String id, String question, String context, String assigneeId, String createdBy,
      String createdAt, String status, String resolutionSourceId) {}

  private final JdbcClient jdbc;
  private final KnowledgeRepository documents;
  private final AccessService access;

  public ProductivityService(JdbcClient jdbc, KnowledgeRepository documents, AccessService access) {
    this.jdbc = jdbc;
    this.documents = documents;
    this.access = access;
  }

  // ---- shared checks -----------------------------------------------------------------------------------------

  /** An active, readable, unlocked (for non-admins) source; anything else looks like it does not exist. */
  Row readable(KbPrincipal user, String rawId) {
    UUID id = uuid(rawId);
    Row row = documents.find(id).orElseThrow(NotFoundException::new);
    if (!access.canRead(user, row.groupId()) || (row.locked() && !user.isAdmin())) throw new NotFoundException();
    return row;
  }

  static UUID uuid(String raw) {
    try {
      return UUID.fromString(raw);
    } catch (IllegalArgumentException | NullPointerException e) {
      throw new NotFoundException();
    }
  }

  private static long userId(String raw) {
    try {
      return Long.parseLong(raw);
    } catch (NumberFormatException | NullPointerException e) {
      throw new IllegalArgumentException("person");
    }
  }

  private void requirePerson(String raw) {
    long id = userId(raw);
    if (jdbc.sql("SELECT count(*) FROM users WHERE id = :id").param("id", id).query(Long.class).single() == 0) {
      throw new IllegalArgumentException("person");
    }
  }

  // ---- people and sources ------------------------------------------------------------------------------------

  public List<Person> people() {
    return jdbc.sql("SELECT id, display_name FROM users WHERE deleted_at IS NULL ORDER BY display_name, id")
        .query((rs, i) -> new Person(Long.toString(rs.getLong(1)), rs.getString(2))).list();
  }

  public Related sourceInfo(KbPrincipal user, String id) {
    Row row = readable(user, id);
    return new Related(row.id().toString(), row.title(), row.type(), row.owner(), row.createdAt().toString());
  }

  // ---- reviews -----------------------------------------------------------------------------------------------

  private static Review review(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    OffsetDateTime due = rs.getObject("due_at", OffsetDateTime.class);
    OffsetDateTime last = rs.getObject("last_reviewed_at", OffsetDateTime.class);
    return new Review(rs.getObject("document_id", UUID.class).toString(), Long.toString(rs.getLong("owner_id")),
        due == null ? null : due.toInstant().toString(), rs.getBoolean("outdated"),
        last == null ? null : last.toInstant().toString(), rs.getString("reviewed_by"));
  }

  public List<Review> reviews(KbPrincipal user) {
    return jdbc.sql("SELECT document_id, owner_id, due_at, outdated, last_reviewed_at, reviewed_by FROM source_reviews")
        .query(ProductivityService::review).list().stream()
        .filter(r -> documents.find(UUID.fromString(r.sourceId()))
            .filter(d -> access.canRead(user, d.groupId()) && (!d.locked() || user.isAdmin())).isPresent())
        .toList();
  }

  public Review saveReview(KbPrincipal user, String sourceId, String ownerId, String dueAt, boolean outdated, boolean markReviewed) {
    requirePerson(ownerId);
    UUID doc = readable(user, sourceId).id();
    Optional<Review> previous = jdbc.sql("SELECT document_id, owner_id, due_at, outdated, last_reviewed_at, reviewed_by FROM source_reviews WHERE document_id = :d")
        .param("d", doc).query(ProductivityService::review).optional();
    if (!user.isAdmin()) {
      if (previous.isEmpty() || !previous.get().ownerId().equals(Long.toString(user.id()))) {
        throw new AccessDeniedException("Only an administrator or assigned owner can update a review.");
      }
      if (!ownerId.equals(previous.get().ownerId())) throw new AccessDeniedException("owner");
    }
    Instant due = dueAt == null ? null : Instant.parse(dueAt);
    Instant reviewedAt = markReviewed ? Instant.now() : previous.map(r -> r.lastReviewedAt() == null ? null : Instant.parse(r.lastReviewedAt())).orElse(null);
    String reviewedBy = markReviewed ? user.name() : previous.map(Review::reviewedBy).orElse(null);
    jdbc.sql("""
        INSERT INTO source_reviews(document_id, owner_id, due_at, outdated, last_reviewed_at, reviewed_by)
        VALUES (:d, :o, :due, :out, :last, :by)
        ON CONFLICT (document_id) DO UPDATE SET owner_id = EXCLUDED.owner_id, due_at = EXCLUDED.due_at,
          outdated = EXCLUDED.outdated, last_reviewed_at = EXCLUDED.last_reviewed_at, reviewed_by = EXCLUDED.reviewed_by""")
        .param("d", doc).param("o", userId(ownerId)).param("due", due == null ? null : OffsetDateTime.ofInstant(due, java.time.ZoneOffset.UTC))
        .param("out", markReviewed ? false : outdated)
        .param("last", reviewedAt == null ? null : OffsetDateTime.ofInstant(reviewedAt, java.time.ZoneOffset.UTC)).param("by", reviewedBy).update();
    return jdbc.sql("SELECT document_id, owner_id, due_at, outdated, last_reviewed_at, reviewed_by FROM source_reviews WHERE document_id = :d")
        .param("d", doc).query(ProductivityService::review).single();
  }

  // ---- requests ----------------------------------------------------------------------------------------------

  private static RequestView request(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    UUID resolution = rs.getObject("resolution_document_id", UUID.class);
    return new RequestView(rs.getObject("id", UUID.class).toString(), rs.getString("question"), rs.getString("context"),
        Long.toString(rs.getLong("assignee_id")), Long.toString(rs.getLong("created_by")),
        rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(), rs.getString("status"),
        resolution == null ? null : resolution.toString());
  }

  private static final String REQUEST_COLUMNS = "id, question, context, assignee_id, created_by, created_at, status, resolution_document_id";

  public List<RequestView> requests(KbPrincipal user) {
    String where = user.isAdmin() ? "" : " WHERE assignee_id = :u OR created_by = :u";
    var statement = jdbc.sql("SELECT " + REQUEST_COLUMNS + " FROM knowledge_requests" + where + " ORDER BY created_at DESC");
    if (!user.isAdmin()) statement = statement.param("u", user.id());
    return statement.query(ProductivityService::request).list();
  }

  public RequestView createRequest(KbPrincipal user, String question, String context, String assigneeId) {
    requirePerson(assigneeId);
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO knowledge_requests(id, question, context, assignee_id, created_by) VALUES (:id, :q, :c, :a, :u)")
        .param("id", id).param("q", question.strip()).param("c", context == null ? "" : context.strip())
        .param("a", userId(assigneeId)).param("u", user.id()).update();
    return jdbc.sql("SELECT " + REQUEST_COLUMNS + " FROM knowledge_requests WHERE id = :id").param("id", id)
        .query(ProductivityService::request).single();
  }

  public RequestView updateRequest(KbPrincipal user, String rawId, String status, String resolutionSourceId) {
    UUID id = uuid(rawId);
    RequestView previous = jdbc.sql("SELECT " + REQUEST_COLUMNS + " FROM knowledge_requests WHERE id = :id").param("id", id)
        .query(ProductivityService::request).optional().orElseThrow(NotFoundException::new);
    boolean involved = user.isAdmin() || previous.assigneeId().equals(Long.toString(user.id()))
        || previous.createdBy().equals(Long.toString(user.id()));
    if (!involved) throw new NotFoundException();
    if (!user.isAdmin() && !previous.assigneeId().equals(Long.toString(user.id()))) {
      throw new AccessDeniedException("Only the assignee or an administrator can update this request.");
    }
    if (!STATUSES.contains(status)) throw new IllegalArgumentException("status");
    if ("resolved".equals(status) && (resolutionSourceId == null || resolutionSourceId.isBlank())) throw new IllegalArgumentException("resolution");
    UUID resolution = resolutionSourceId == null || resolutionSourceId.isBlank() ? null : readable(user, resolutionSourceId).id();
    jdbc.sql("UPDATE knowledge_requests SET status = :s, resolution_document_id = :r WHERE id = :id")
        .param("s", status).param("r", resolution).param("id", id).update();
    return jdbc.sql("SELECT " + REQUEST_COLUMNS + " FROM knowledge_requests WHERE id = :id").param("id", id)
        .query(ProductivityService::request).single();
  }

  /**
   * Deletes a knowledge request for good. Only an administrator may delete; anyone else gets 404 for a request they
   * cannot see and 403 for one they can. Nothing else references a request, so no other rows change.
   */
  public void deleteRequest(KbPrincipal user, String rawId) {
    UUID id = uuid(rawId);
    RequestView previous = jdbc.sql("SELECT " + REQUEST_COLUMNS + " FROM knowledge_requests WHERE id = :id").param("id", id)
        .query(ProductivityService::request).optional().orElseThrow(NotFoundException::new);
    boolean involved = user.isAdmin() || previous.assigneeId().equals(Long.toString(user.id()))
        || previous.createdBy().equals(Long.toString(user.id()));
    if (!involved) throw new NotFoundException();
    if (!user.isAdmin()) throw new AccessDeniedException("Only an administrator can delete a request.");
    jdbc.sql("DELETE FROM knowledge_requests WHERE id = :id").param("id", id).update();
  }
}
