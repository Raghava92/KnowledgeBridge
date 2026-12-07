package com.knowledgebridge.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Append-only audit trail. Callers pass identifiers and short descriptions, never secrets or content. Every row carries the
 * hash of the row before it, so a removed or edited row shows up in {@link #verifyChain()}.
 */
@Service
public class AuditService {
  /** Serialises writers so two rows never chain from the same predecessor. */
  private static final long CHAIN_LOCK = 884_201L;

  /** How far the chain checked out: {@code brokenAt} is the id of the first row that does not match, or null. */
  public record Chain(long checked, Long brokenAt) {}

  private final JdbcClient jdbc;

  public AuditService(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  static String hash(String previous, Long actorId, String action, String target, String detail, Instant at) {
    String text = String.join("|", previous == null ? "" : previous, actorId == null ? "" : actorId.toString(), action,
        target == null ? "" : target, detail == null ? "" : detail, at.toString());
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  @Transactional
  public void record(Long actorId, String action, String target, String detail) {
    String shortDetail = detail == null ? null : detail.substring(0, Math.min(detail.length(), 500));
    jdbc.sql("SELECT 1 FROM (SELECT pg_advisory_xact_lock(:k)) AS locked").param("k", CHAIN_LOCK).query(Integer.class).single();
    String previous = jdbc.sql("SELECT hash FROM audit_log WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1")
        .query(String.class).optional().orElse("");
    Instant at = Instant.now().truncatedTo(ChronoUnit.MICROS);
    jdbc.sql("""
        INSERT INTO audit_log(at, actor_id, action, target, detail, prev_hash, hash)
        VALUES (:at, :a, :act, :t, :d, :p, :h)""")
        .param("at", OffsetDateTime.ofInstant(at, ZoneOffset.UTC)).param("a", actorId).param("act", action).param("t", target)
        .param("d", shortDetail).param("p", previous).param("h", hash(previous, actorId, action, target, shortDetail, at)).update();
  }

  /** Recomputes every hashed row in order. Rows from before the chain existed (no hash) are skipped. */
  public Chain verifyChain() {
    record Row(long id, Long actor, String action, String target, String detail, Instant at, String prev, String hash) {}
    List<Row> rows = jdbc.sql("""
        SELECT id, actor_id, action, target, detail, at, prev_hash, hash FROM audit_log WHERE hash IS NOT NULL ORDER BY id""")
        .query((rs, i) -> {
          long actorColumn = rs.getLong("actor_id");
          Long actor = rs.wasNull() ? null : actorColumn; // wasNull() refers to the column read just before it
          return new Row(rs.getLong("id"), actor, rs.getString("action"), rs.getString("target"),
              rs.getString("detail"), rs.getObject("at", OffsetDateTime.class).toInstant(),
              rs.getString("prev_hash"), rs.getString("hash"));
        }).list();
    String previous = null;
    for (Row row : rows) {
      boolean linked = previous == null ? row.prev() != null : previous.equals(row.prev());
      if (!linked || !hash(row.prev(), row.actor(), row.action(), row.target(), row.detail(), row.at()).equals(row.hash())) {
        return new Chain(rows.indexOf(row), row.id());
      }
      previous = row.hash();
    }
    return new Chain(rows.size(), null);
  }

  /** Removes every entry and returns how many there were. The caller records who cleared the log. */
  public int clear() {
    return jdbc.sql("DELETE FROM audit_log").update();
  }

  public List<Map<String, Object>> recent(int limit) {
    return jdbc.sql("""
        SELECT a.id, a.at, u.display_name AS actor, a.action, a.target, a.detail
          FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT :n""")
        .param("n", Math.max(1, Math.min(limit, 500)))
        .query((rs, i) -> {
          Map<String, Object> row = new LinkedHashMap<>();
          row.put("id", rs.getLong("id"));
          row.put("at", rs.getObject("at", OffsetDateTime.class).toInstant().toString());
          row.put("actor", rs.getString("actor"));
          row.put("action", rs.getString("action"));
          row.put("target", rs.getString("target"));
          row.put("detail", rs.getString("detail"));
          return row;
        }).list();
  }
}
