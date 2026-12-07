package com.knowledgebridge.media;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** The media_assets rows: one per recording, holding where the original is stored and how far transcription got. */
@Repository
public class MediaRepository {
  /** One recording. {@code storageName} is null once the original was discarded. */
  public record Asset(UUID documentId, String kind, String fileName, String mime, long sizeBytes, String sha256,
      String storageName, Integer durationSeconds, int progress, String phase, String errorCode, String engine, String language,
      java.time.Instant startedAt) {}

  private final JdbcClient jdbc;

  public MediaRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static final String COLUMNS = """
      document_id, kind, file_name, mime, size_bytes, sha256, storage_name, duration_seconds, progress, phase, error_code, engine, language,
      started_at""";

  private static Asset map(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Asset(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getString(6),
        rs.getString(7), (Integer) rs.getObject(8), rs.getInt(9), rs.getString(10), rs.getString(11), rs.getString(12), rs.getString(13),
        java.util.Optional.ofNullable(rs.getObject(14, java.time.OffsetDateTime.class)).map(java.time.OffsetDateTime::toInstant).orElse(null));
  }

  /** Inserts the asset for a document that was just created. */
  public void insert(UUID documentId, String kind, String fileName, String mime, long size, String sha256, String storageName) {
    jdbc.sql("INSERT INTO media_assets(document_id, kind, file_name, mime, size_bytes, sha256, storage_name) VALUES (:d, :k, :f, :m, :s, :h, :n)")
        .param("d", documentId).param("k", kind).param("f", fileName).param("m", mime).param("s", size).param("h", sha256)
        .param("n", storageName).update();
  }

  public Optional<Asset> find(UUID documentId) {
    return jdbc.sql("SELECT " + COLUMNS + " FROM media_assets WHERE document_id = :d").param("d", documentId)
        .query((rs, i) -> map(rs)).optional();
  }

  /** All assets of the given documents, for the knowledge list. */
  public java.util.Map<UUID, Asset> findAll(java.util.Collection<UUID> documentIds) {
    if (documentIds.isEmpty()) return java.util.Map.of();
    java.util.Map<UUID, Asset> out = new java.util.HashMap<>();
    jdbc.sql("SELECT " + COLUMNS + " FROM media_assets WHERE document_id IN (:ids)").param("ids", documentIds)
        .query((rs, i) -> map(rs)).list().forEach(a -> out.put(a.documentId(), a));
    return out;
  }

  /** A live (not trashed) recording with the same bytes, if any. */
  public Optional<UUID> sameBytes(String sha256) {
    return jdbc.sql("""
        SELECT m.document_id FROM media_assets m JOIN documents d ON d.id = m.document_id
         WHERE m.sha256 = :h AND d.deleted_at IS NULL LIMIT 1""").param("h", sha256).query(UUID.class).optional();
  }

  public void phase(UUID documentId, String phase, int progress, String errorCode) {
    // Entering 'extracting' starts a new run: its start time is what the activity panel counts from.
    jdbc.sql("""
        UPDATE media_assets SET phase = :p, progress = :g, error_code = :e, updated_at = now(),
               started_at = CASE WHEN :p = 'extracting' THEN now() ELSE started_at END WHERE document_id = :d""")
        .param("p", phase).param("g", Math.max(0, Math.min(100, progress))).param("e", errorCode).param("d", documentId).update();
  }

  public void progress(UUID documentId, int progress) {
    jdbc.sql("UPDATE media_assets SET progress = :g, updated_at = now() WHERE document_id = :d AND phase = 'transcribing'")
        .param("g", Math.max(0, Math.min(100, progress))).param("d", documentId).update();
  }

  public void finished(UUID documentId, Integer durationSeconds, String engine, String language) {
    jdbc.sql("""
        UPDATE media_assets SET phase = 'transcribed', progress = 100, error_code = NULL, duration_seconds = :t, engine = :e,
               language = :l, updated_at = now() WHERE document_id = :d""")
        .param("t", durationSeconds).param("e", engine).param("l", language).param("d", documentId).update();
  }

  public void duration(UUID documentId, int seconds) {
    jdbc.sql("UPDATE media_assets SET duration_seconds = :t WHERE document_id = :d").param("t", seconds).param("d", documentId).update();
  }

  public void discardOriginal(UUID documentId) {
    jdbc.sql("UPDATE media_assets SET storage_name = NULL WHERE document_id = :d").param("d", documentId).update();
  }

  /** Every stored file name still owned by a document (trashed ones included: they can be restored). */
  public List<String> storedNames() {
    return jdbc.sql("SELECT storage_name FROM media_assets WHERE storage_name IS NOT NULL").query(String.class).list();
  }

  /** Recordings left mid-way by a restart; they are queued again on startup. */
  public List<UUID> unfinished() {
    return jdbc.sql("""
        SELECT m.document_id FROM media_assets m JOIN documents d ON d.id = m.document_id
         WHERE m.phase IN ('queued', 'extracting', 'transcribing') AND d.deleted_at IS NULL""").query(UUID.class).list();
  }
}
