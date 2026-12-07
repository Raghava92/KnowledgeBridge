package com.knowledgebridge.auth;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** The signed-in browser sessions of each person: listed in Security, and ended from there. */
@Repository
public class DeviceSessions {
  public record Device(UUID id, String userAgent, String address, java.time.Instant createdAt, java.time.Instant lastSeenAt) {}

  private static final int MAX_AGENT = 300;
  private static final int MAX_LISTED = 25;

  private final JdbcClient jdbc;

  public DeviceSessions(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public UUID register(long userId, String userAgent, String address) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO user_sessions(id, user_id, user_agent, address) VALUES (:id, :u, :ua, :ip)")
        .param("id", id).param("u", userId).param("ua", clip(userAgent, MAX_AGENT)).param("ip", clip(address, 64)).update();
    return id;
  }

  /** False once the session was ended from the device list (or its row is gone). */
  public boolean isActive(UUID id, long userId) {
    return jdbc.sql("SELECT count(*) FROM user_sessions WHERE id = :id AND user_id = :u AND revoked_at IS NULL")
        .param("id", id).param("u", userId).query(Long.class).single() > 0;
  }

  public void touch(UUID id) {
    jdbc.sql("UPDATE user_sessions SET last_seen_at = now() WHERE id = :id").param("id", id).update();
  }

  public List<Device> list(long userId) {
    return jdbc.sql("""
        SELECT id, user_agent, address, created_at, last_seen_at FROM user_sessions
         WHERE user_id = :u AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT :n""")
        .param("u", userId).param("n", MAX_LISTED)
        .query((rs, i) -> new Device(rs.getObject("id", UUID.class), rs.getString("user_agent"), rs.getString("address"),
            rs.getObject("created_at", OffsetDateTime.class).toInstant(), rs.getObject("last_seen_at", OffsetDateTime.class).toInstant()))
        .list();
  }

  /** Only the owner can end a session: the id alone is not enough. */
  public boolean revoke(UUID id, long userId) {
    return jdbc.sql("UPDATE user_sessions SET revoked_at = now() WHERE id = :id AND user_id = :u AND revoked_at IS NULL")
        .param("id", id).param("u", userId).update() > 0;
  }

  public int revokeOthers(long userId, UUID keep) {
    return jdbc.sql("UPDATE user_sessions SET revoked_at = now() WHERE user_id = :u AND id <> :keep AND revoked_at IS NULL")
        .param("u", userId).param("keep", keep).update();
  }

  /** Rows of sessions that ended long ago carry no use; the list only ever shows live ones. */
  public int purgeOlderThanDays(int days) {
    return jdbc.sql("DELETE FROM user_sessions WHERE last_seen_at < now() - make_interval(days => :d)").param("d", days).update();
  }

  private static String clip(String value, int max) {
    if (value == null) return "";
    String clean = value.replaceAll("[\\p{Cntrl}]", " ").strip();
    return clean.length() <= max ? clean : clean.substring(0, max);
  }
}
