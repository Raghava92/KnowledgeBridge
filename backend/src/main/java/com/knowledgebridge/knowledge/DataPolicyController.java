package com.knowledgebridge.knowledge;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.query.ClassificationGate;
import com.knowledgebridge.web.NotFoundException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Which documents are sensitive and which models are trusted not to keep what they are sent. Admin only (the /api/admin path
 * rule); changes need a recent password check (StepUpFilter) and are audited.
 */
@RestController
@RequestMapping("/api/admin/data-policy")
public class DataPolicyController {
  private static final int LISTED = 1000;

  record DocumentLevel(@NotBlank @Size(max = 20) String classification) {}

  record ModelRetention(boolean zeroRetention) {}

  private final JdbcClient jdbc;
  private final AuditService audit;
  private com.knowledgebridge.query.ResponseCache cache;

  public DataPolicyController(JdbcClient jdbc, AuditService audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  /** Saved answers are cleared of a document when it becomes confidential or restricted; absent in unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setCache(com.knowledgebridge.query.ResponseCache cache) {
    this.cache = cache;
  }

  /** Every document with its level and folder ({@code folderId} is null for items outside folders). */
  @GetMapping("/documents")
  List<Map<String, Object>> documents() {
    return jdbc.sql("SELECT id, title, group_id, classification, folder_id FROM documents WHERE deleted_at IS NULL ORDER BY title LIMIT :n")
        .param("n", LISTED).query((rs, i) -> {
          Map<String, Object> row = new HashMap<>();
          row.put("id", rs.getObject("id", UUID.class).toString());
          row.put("title", rs.getString("title"));
          row.put("groupId", rs.getString("group_id"));
          row.put("classification", rs.getString("classification"));
          UUID folder = rs.getObject("folder_id", UUID.class);
          row.put("folderId", folder == null ? null : folder.toString());
          return row;
        }).list();
  }

  /** Sets one level on every item in a folder and its subfolders (not in Trash); returns how many changed. */
  @PutMapping("/folders/{id}")
  Map<String, Object> setFolder(@PathVariable UUID id, @Valid @RequestBody DocumentLevel body) {
    KbPrincipal actor = CurrentUser.require();
    if (!ClassificationGate.LEVELS.contains(body.classification())) throw new IllegalArgumentException("classification");
    long found = jdbc.sql("SELECT count(*) FROM knowledge_folders WHERE id = :id AND deleted_at IS NULL").param("id", id)
        .query(Long.class).single();
    if (found == 0) throw new NotFoundException();
    List<UUID> changed = jdbc.sql("""
        WITH RECURSIVE tree AS (
          SELECT id FROM knowledge_folders WHERE id = :id AND deleted_at IS NULL
          UNION ALL
          SELECT f.id FROM knowledge_folders f JOIN tree t ON f.parent_id = t.id WHERE f.deleted_at IS NULL)
        UPDATE documents SET classification = :c, updated_at = now()
        WHERE deleted_at IS NULL AND folder_id IN (SELECT id FROM tree) RETURNING id""")
        .param("id", id).param("c", body.classification()).query(UUID.class).list();
    int dropped = 0;
    if (!List.of("public", "internal").contains(body.classification()) && cache != null) {
      for (UUID document : changed) dropped += cache.removeBySource(document.toString());
    }
    audit.record(actor.id(), "data-policy.folder", id.toString(), body.classification() + ", items: " + changed.size()
        + (dropped > 0 ? ", saved answers removed: " + dropped : ""));
    return Map.of("id", id.toString(), "classification", body.classification(), "updated", changed.size());
  }

  /** Setting a level the database does not know is a 400 before it reaches the constraint. */
  @PutMapping("/documents/{id}")
  Map<String, String> setDocument(@PathVariable UUID id, @Valid @RequestBody DocumentLevel body) {
    KbPrincipal actor = CurrentUser.require();
    if (!ClassificationGate.LEVELS.contains(body.classification())) throw new IllegalArgumentException("classification");
    int changed = jdbc.sql("UPDATE documents SET classification = :c, updated_at = now() WHERE id = :id AND deleted_at IS NULL")
        .param("c", body.classification()).param("id", id).update();
    if (changed == 0) throw new NotFoundException();
    // A saved answer built while the document was open must not outlive a stricter level: it would be shown and reworded again.
    int dropped = !List.of("public", "internal").contains(body.classification()) && cache != null ? cache.removeBySource(id.toString()) : 0;
    audit.record(actor.id(), "data-policy.document", id.toString(), body.classification() + (dropped > 0 ? ", saved answers removed: " + dropped : ""));
    return Map.of("id", id.toString(), "classification", body.classification());
  }

  @GetMapping("/models")
  List<Map<String, Object>> models() {
    return jdbc.sql("SELECT id, name, hosting, zero_retention FROM models WHERE deleted_at IS NULL ORDER BY position, name")
        .query((rs, i) -> Map.<String, Object>of("id", rs.getObject("id", UUID.class).toString(), "name", rs.getString("name"),
            "hosting", rs.getString("hosting"), "zeroRetention", rs.getBoolean("zero_retention"))).list();
  }

  @PutMapping("/models/{id}")
  Map<String, Object> setModel(@PathVariable UUID id, @RequestBody ModelRetention body) {
    KbPrincipal actor = CurrentUser.require();
    int changed = jdbc.sql("UPDATE models SET zero_retention = :z, updated_at = now() WHERE id = :id AND deleted_at IS NULL")
        .param("z", body.zeroRetention()).param("id", id).update();
    if (changed == 0) throw new NotFoundException();
    audit.record(actor.id(), "data-policy.model", id.toString(), "zero-retention=" + body.zeroRetention());
    return Map.of("id", id.toString(), "zeroRetention", body.zeroRetention());
  }

  /** People who can be exported or erased: not those in Trash. */
  @GetMapping("/people")
  List<Map<String, Object>> people() {
    return jdbc.sql("SELECT id, username, display_name FROM users WHERE deleted_at IS NULL ORDER BY display_name LIMIT :n")
        .param("n", LISTED).query((rs, i) -> Map.<String, Object>of("id", rs.getLong("id"), "email", rs.getString("username"),
            "name", rs.getString("display_name"))).list();
  }
}
