package com.knowledgebridge.knowledge;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
public class KnowledgeRepository {
  public record Row(UUID id, String groupId, String title, String description, String type, String fileName,
      boolean downloadAllowed, String markdown, String status, String errorCode, int revision, String owner,
      Instant createdAt, Long fileSize, String mime, boolean locked, Instant trashedAt, String entitiesJson,
      boolean workspace, String notes) {
    /** Items made before workspaces: no notes, at most one stored file. */
    public Row(UUID id, String groupId, String title, String description, String type, String fileName,
        boolean downloadAllowed, String markdown, String status, String errorCode, int revision, String owner,
        Instant createdAt, Long fileSize, String mime, boolean locked, Instant trashedAt, String entitiesJson) {
      this(id, groupId, title, description, type, fileName, downloadAllowed, markdown, status, errorCode, revision, owner,
          createdAt, fileSize, mime, locked, trashedAt, entitiesJson, false, "");
    }

    public boolean isNote() {
      return "note".equals(type);
    }
  }

  /** A file inside a workspace. {@code markdown} is its parsed text; {@code errorCode} is set when parsing failed. */
  public record Attachment(UUID id, UUID documentId, String name, String mime, String type, long size, String markdown,
      String errorCode, int position) {}

  /** A file received for a workspace, already checked for type and size. */
  public record Upload(String name, String mime, String type, byte[] content) {}

  private static final String BASE = """
      SELECT d.id, d.group_id, d.title, d.description, d.type, d.file_name, d.download_allowed, d.markdown,
             d.status, d.error_code, d.revision, u.display_name AS owner, d.created_at,
             f.size_bytes, f.mime, d.locked, d.deleted_at, d.entities::text AS entities, d.workspace, d.notes
        FROM documents d JOIN users u ON u.id = d.owner_id
        LEFT JOIN document_files f ON f.document_id = d.id""";
  private static final String SELECT = BASE + " WHERE d.deleted_at IS NULL";
  private static final String TRASHED = BASE + " WHERE d.deleted_at IS NOT NULL";

  private final JdbcClient jdbc;

  public KnowledgeRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static Row map(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    long size = rs.getLong("size_bytes");
    Long fileSize = rs.wasNull() ? null : size;
    OffsetDateTime trashedAt = rs.getObject("deleted_at", OffsetDateTime.class);
    return new Row(rs.getObject("id", UUID.class), rs.getString("group_id"), rs.getString("title"),
        rs.getString("description"), rs.getString("type"), rs.getString("file_name"),
        rs.getBoolean("download_allowed"), rs.getString("markdown"), rs.getString("status"),
        rs.getString("error_code"), rs.getInt("revision"), rs.getString("owner"),
        rs.getObject("created_at", OffsetDateTime.class).toInstant(), fileSize, rs.getString("mime"),
        rs.getBoolean("locked"), trashedAt == null ? null : trashedAt.toInstant(), rs.getString("entities"),
        rs.getBoolean("workspace"), rs.getString("notes"));
  }

  /** Puts an item in a folder; null leaves it at the top level and does nothing. */
  public void setFolder(UUID id, UUID folderId) {
    if (folderId == null) return;
    jdbc.sql("UPDATE documents SET folder_id = :f WHERE id = :id").param("f", folderId).param("id", id).update();
  }

  public Optional<Row> find(UUID id) {
    return jdbc.sql(SELECT + " AND d.id = :id").param("id", id).query(KnowledgeRepository::map).optional();
  }

  public Optional<Row> findTrashed(UUID id) {
    return jdbc.sql(TRASHED + " AND d.id = :id").param("id", id).query(KnowledgeRepository::map).optional();
  }

  public List<Row> listTrashed() {
    return jdbc.sql(TRASHED + " ORDER BY d.deleted_at DESC").query(KnowledgeRepository::map).list();
  }

  public void trash(UUID id) {
    jdbc.sql("UPDATE documents SET deleted_at = now(), updated_at = now() WHERE id = :id AND deleted_at IS NULL")
        .param("id", id).update();
  }

  /** Restores from Trash and queues re-indexing, because the GBrain page was removed when it was trashed. */
  public void untrash(UUID id) {
    jdbc.sql("""
        UPDATE documents SET deleted_at = NULL, revision = revision + 1, status = 'pending', error_code = NULL,
               updated_at = now() WHERE id = :id AND deleted_at IS NOT NULL""").param("id", id).update();
  }

  public void setLocked(UUID id, boolean locked) {
    jdbc.sql("UPDATE documents SET locked = :l, updated_at = now() WHERE id = :id").param("l", locked).param("id", id).update();
  }

  public int retentionDays() {
    return jdbc.sql("SELECT value FROM app_settings WHERE key = 'trash_retention_days'")
        .query((rs, i) -> Integer.parseInt(rs.getString(1))).optional().orElse(30);
  }

  public void setRetentionDays(int days) {
    jdbc.sql("""
        INSERT INTO app_settings(key, value) VALUES ('trash_retention_days', :v)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value""").param("v", Integer.toString(days)).update();
  }

  public List<UUID> expiredTrash(int retentionDays) {
    return jdbc.sql("SELECT id FROM documents WHERE deleted_at IS NOT NULL AND deleted_at < now() - make_interval(days => :d)")
        .param("d", retentionDays).query((rs, i) -> rs.getObject(1, UUID.class)).list();
  }

  public List<Row> list(Collection<String> groups) {
    if (groups.isEmpty()) return List.of();
    return jdbc.sql(SELECT + " AND d.group_id IN (:groups) ORDER BY d.created_at DESC")
        .param("groups", groups).query(KnowledgeRepository::map).list();
  }

  public UUID insert(String groupId, String title, String description, String type, String fileName,
      boolean downloadAllowed, String markdown, long ownerId, String entitiesJson) {
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        INSERT INTO documents(id, group_id, title, description, type, file_name, download_allowed, markdown, status, owner_id, entities)
        VALUES (:id, :g, :t, :d, :type, :f, :dl, :md, 'pending', :o, CAST(:ent AS jsonb))""")
        .param("id", id).param("g", groupId).param("t", title).param("d", description).param("type", type)
        .param("f", fileName).param("dl", downloadAllowed).param("md", markdown).param("o", ownerId)
        .param("ent", entitiesJson == null ? "[]" : entitiesJson).update();
    return id;
  }

  public void insertFile(UUID id, String mime, byte[] content) {
    jdbc.sql("INSERT INTO document_files(document_id, mime, size_bytes, content) VALUES (:id, :m, :s, :c)")
        .param("id", id).param("m", mime).param("s", content.length).param("c", content).update();
  }

  public Optional<byte[]> fileBytes(UUID id) {
    return jdbc.sql("SELECT content FROM document_files WHERE document_id = :id").param("id", id)
        .query((rs, i) -> rs.getBytes(1)).optional();
  }

  // ---- workspaces: notes plus any number of files ------------------------------------------------------------------

  private static final String ATTACHMENT_COLUMNS = "id, document_id, name, mime, type, size_bytes, markdown, error_code, position";

  private static Attachment attachment(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    return new Attachment(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
        rs.getString(5), rs.getLong(6), rs.getString(7), rs.getString(8), rs.getInt(9));
  }

  public List<Attachment> attachments(UUID documentId) {
    return jdbc.sql("SELECT " + ATTACHMENT_COLUMNS + " FROM document_attachments WHERE document_id = :d ORDER BY position, created_at, id")
        .param("d", documentId).query(KnowledgeRepository::attachment).list();
  }

  /** One query for a whole list of workspaces, keyed by document. */
  public java.util.Map<UUID, List<Attachment>> attachmentsFor(Collection<UUID> documentIds) {
    java.util.Map<UUID, List<Attachment>> byDocument = new java.util.HashMap<>();
    if (documentIds.isEmpty()) return byDocument;
    jdbc.sql("SELECT " + ATTACHMENT_COLUMNS + " FROM document_attachments WHERE document_id IN (:ids) ORDER BY position, created_at, id")
        .param("ids", documentIds).query(KnowledgeRepository::attachment).list()
        .forEach(a -> byDocument.computeIfAbsent(a.documentId(), k -> new java.util.ArrayList<>()).add(a));
    return byDocument;
  }

  public Optional<byte[]> attachmentBytes(UUID documentId, UUID attachmentId) {
    return jdbc.sql("SELECT content FROM document_attachments WHERE id = :a AND document_id = :d")
        .param("a", attachmentId).param("d", documentId).query((rs, i) -> rs.getBytes(1)).optional();
  }

  public void setAttachmentResult(UUID attachmentId, String markdown, String errorCode) {
    jdbc.sql("UPDATE document_attachments SET markdown = :m, error_code = :e WHERE id = :id")
        .param("m", markdown).param("e", errorCode).param("id", attachmentId).update();
  }

  /** Lets a retry parse files that failed before (a parser fix, a transient problem). */
  public void clearAttachmentErrors(UUID documentId) {
    jdbc.sql("UPDATE document_attachments SET error_code = NULL WHERE document_id = :d AND error_code IS NOT NULL")
        .param("d", documentId).update();
  }

  /** Creates a workspace in one transaction. */
  @Transactional
  public UUID createWorkspace(String groupId, String title, String description, boolean downloadAllowed, String notes,
      List<Upload> uploads, long ownerId, String entitiesJson) {
    UUID id = insert(groupId, title, description, "note", null, downloadAllowed, "", ownerId, entitiesJson);
    jdbc.sql("UPDATE documents SET workspace = TRUE, notes = :n WHERE id = :id").param("n", notes).param("id", id).update();
    addUploads(id, uploads, 0);
    return id;
  }

  private void addUploads(UUID documentId, List<Upload> uploads, int firstPosition) {
    int position = firstPosition;
    for (Upload upload : uploads) {
      jdbc.sql("""
          INSERT INTO document_attachments(id, document_id, name, mime, type, size_bytes, content, position)
          VALUES (:id, :d, :n, :m, :t, :s, :c, :p)""")
          .param("id", UUID.randomUUID()).param("d", documentId).param("n", upload.name()).param("m", upload.mime())
          .param("t", upload.type()).param("s", upload.content().length).param("c", upload.content()).param("p", position++).update();
    }
  }

  /**
   * Applies a workspace edit in one transaction: converts a note or single-file item to a workspace when needed, removes
   * the chosen files, adds the new ones, and queues re-indexing. Throws IllegalArgumentException (rolling back) when
   * nothing would be left.
   */
  @Transactional
  public void applyWorkspace(UUID id, String title, String description, boolean downloadAllowed, String notes,
      String entitiesJsonOrNull, String groupOrNull, List<Upload> uploads, Collection<UUID> removeIds, boolean removeOriginal) {
    Row row = find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    if (!row.workspace()) {
      jdbc.sql("UPDATE documents SET workspace = TRUE, type = 'note', file_name = NULL, notes = :n WHERE id = :id")
          .param("n", notes).param("id", id).update();
      if (row.fileName() != null) {
        if (!removeOriginal) {
          // The original keeps its parsed text, so converting never needs to re-parse it.
          jdbc.sql("""
              INSERT INTO document_attachments(id, document_id, name, mime, type, size_bytes, content, markdown, position)
              SELECT :aid, d.id, :name, f.mime, :type, f.size_bytes, f.content, d.markdown, 0
                FROM documents d JOIN document_files f ON f.document_id = d.id WHERE d.id = :id""")
              .param("aid", UUID.randomUUID()).param("name", row.fileName()).param("type", row.type()).param("id", id).update();
        }
        jdbc.sql("DELETE FROM document_files WHERE document_id = :id").param("id", id).update();
      }
    } else {
      jdbc.sql("UPDATE documents SET notes = :n WHERE id = :id").param("n", notes).param("id", id).update();
    }
    for (UUID attachmentId : removeIds) {
      jdbc.sql("DELETE FROM document_attachments WHERE id = :a AND document_id = :d").param("a", attachmentId).param("d", id).update();
    }
    int next = jdbc.sql("SELECT COALESCE(max(position) + 1, 0) FROM document_attachments WHERE document_id = :d")
        .param("d", id).query(Integer.class).single();
    addUploads(id, uploads, next);
    long files = jdbc.sql("SELECT count(*) FROM document_attachments WHERE document_id = :d").param("d", id).query(Long.class).single();
    if (files == 0 && notes.isBlank()) throw new IllegalArgumentException("empty-workspace");
    jdbc.sql("""
        UPDATE documents SET title = :t, description = :d, download_allowed = :dl,
               entities = COALESCE(CAST(:ent AS jsonb), entities), group_id = COALESCE(:grp, group_id),
               revision = revision + 1, status = 'pending', error_code = NULL, updated_at = now()
         WHERE id = :id""")
        .param("t", title).param("d", description).param("dl", downloadAllowed).param("ent", entitiesJsonOrNull)
        .param("grp", groupOrNull).param("id", id).update();
  }

  /** Replaces the single stored file of a pre-workspace item. */
  @Transactional
  public void replaceFile(UUID id, String type, String fileName, String mime, byte[] content, String title,
      String description, boolean downloadAllowed) {
    jdbc.sql("""
        UPDATE documents SET type = :type, file_name = :f, title = :t, description = :d, download_allowed = :dl,
               revision = revision + 1, status = 'pending', error_code = NULL, updated_at = now()
         WHERE id = :id""")
        .param("type", type).param("f", fileName).param("t", title).param("d", description).param("dl", downloadAllowed)
        .param("id", id).update();
    jdbc.sql("DELETE FROM document_files WHERE document_id = :id").param("id", id).update();
    insertFile(id, mime, content);
  }

  /**
   * Removes one file from an item in Trash. The GBrain page is already gone, so only the rows and the stored text change;
   * the item is re-indexed when it is restored. Returns false when the file does not belong to the item.
   */
  @Transactional
  public boolean removeTrashedFile(Row row, String fileId) {
    if (row.workspace()) {
      UUID attachmentId;
      try {
        attachmentId = UUID.fromString(fileId);
      } catch (IllegalArgumentException e) {
        return false;
      }
      if (jdbc.sql("DELETE FROM document_attachments WHERE id = :a AND document_id = :d").param("a", attachmentId)
          .param("d", row.id()).update() == 0) return false;
      setMarkdown(row.id(), WorkspaceText.combine(row.notes(), attachments(row.id())));
    } else {
      if (row.fileName() == null || !row.id().toString().equals(fileId)) return false;
      jdbc.sql("DELETE FROM document_files WHERE document_id = :id").param("id", row.id()).update();
      jdbc.sql("UPDATE documents SET type = 'note', file_name = NULL, markdown = '' WHERE id = :id").param("id", row.id()).update();
    }
    jdbc.sql("UPDATE documents SET status = 'pending', error_code = NULL, updated_at = now() WHERE id = :id").param("id", row.id()).update();
    return true;
  }

  public void setStatus(UUID id, String status, String errorCode) {
    jdbc.sql("UPDATE documents SET status = :s, error_code = :e WHERE id = :id")
        .param("s", status).param("e", errorCode).param("id", id).update();
  }

  public void setMarkdown(UUID id, String markdown) {
    jdbc.sql("UPDATE documents SET markdown = :m WHERE id = :id").param("m", markdown).param("id", id).update();
  }

  /** Edits metadata (and note text when given), bumps the revision and queues re-indexing. */
  public void revise(UUID id, String title, String description, boolean downloadAllowed, String markdownOrNull,
      String entitiesJsonOrNull, String groupOrNull) {
    jdbc.sql("""
        UPDATE documents SET title = :t, description = :d, download_allowed = :dl,
               markdown = COALESCE(:m, markdown), entities = COALESCE(CAST(:ent AS jsonb), entities),
               group_id = COALESCE(:grp, group_id), revision = revision + 1, status = 'pending',
               error_code = NULL, updated_at = now() WHERE id = :id""")
        .param("t", title).param("d", description).param("dl", downloadAllowed).param("m", markdownOrNull)
        .param("ent", entitiesJsonOrNull).param("grp", groupOrNull).param("id", id).update();
  }

  /** Marks every active document for re-indexing and returns their ids (used to rebuild GBrain from PostgreSQL). */
  public List<UUID> requeueAll() {
    return jdbc.sql("""
        UPDATE documents SET revision = revision + 1, status = 'pending', error_code = NULL
         WHERE deleted_at IS NULL RETURNING id""").query((rs, i) -> rs.getObject(1, UUID.class)).list();
  }

  public java.util.Map<String, Long> statusCounts() {
    java.util.Map<String, Long> counts = new java.util.LinkedHashMap<>();
    jdbc.sql("SELECT status, count(*) FROM documents WHERE deleted_at IS NULL GROUP BY status")
        .query((rs, i) -> { counts.put(rs.getString(1), rs.getLong(2)); return null; }).list();
    return counts;
  }

  /** Active, completed documents that carry entity tags, in the given groups (for entity search). */
  public List<Row> withEntities(Collection<String> groups) {
    if (groups.isEmpty()) return List.of();
    return jdbc.sql(SELECT + " AND d.status = 'completed' AND d.entities <> '[]'::jsonb AND d.group_id IN (:groups) ORDER BY d.created_at DESC LIMIT 2000")
        .param("groups", groups).query(KnowledgeRepository::map).list();
  }

  public void requeue(UUID id) {
    jdbc.sql("UPDATE documents SET revision = revision + 1, status = 'pending', error_code = NULL WHERE id = :id")
        .param("id", id).update();
  }

  public void delete(UUID id) {
    jdbc.sql("DELETE FROM documents WHERE id = :id").param("id", id).update();
  }
}
