package com.knowledgebridge.ops;

import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Deletes old operational records by age, one schedule per data class. Every schedule is off (0 days) until an operator sets
 * it, so nothing is removed by surprise: {@code kb.retention.usage-days} (usage records), {@code kb.retention.audit-days}
 * (audit log), {@code kb.retention.notifications-days} (read notifications), {@code kb.retention.sessions-days} (ended
 * device sessions). Trash has its own schedule in Knowledge. Removing the oldest audit rows leaves the hash chain valid:
 * it then starts at the oldest row that is left.
 */
@Component
public class DataRetention {
  private static final Logger log = LoggerFactory.getLogger(DataRetention.class);

  private final JdbcClient jdbc;
  private final int usageDays;
  private final int auditDays;
  private final int notificationDays;
  private final int sessionDays;

  public DataRetention(JdbcClient jdbc, @Value("${kb.retention.usage-days:0}") int usageDays,
      @Value("${kb.retention.audit-days:0}") int auditDays, @Value("${kb.retention.notifications-days:0}") int notificationDays,
      @Value("${kb.retention.sessions-days:0}") int sessionDays) {
    this.jdbc = jdbc;
    this.usageDays = Math.max(0, usageDays);
    this.auditDays = Math.max(0, auditDays);
    this.notificationDays = Math.max(0, notificationDays);
    this.sessionDays = Math.max(0, sessionDays);
  }

  /** Runs every schedule that is on and returns how many rows each removed. */
  @Scheduled(initialDelay = 120_000, fixedDelay = 86_400_000)
  public Map<String, Integer> purge() {
    Map<String, Integer> removed = new LinkedHashMap<>();
    if (usageDays > 0) {
      removed.put("usage_events", jdbc.sql("DELETE FROM usage_events WHERE created_at < now() - make_interval(days => :d)").param("d", usageDays).update());
    }
    if (auditDays > 0) {
      removed.put("audit_log", jdbc.sql("DELETE FROM audit_log WHERE at < now() - make_interval(days => :d)").param("d", auditDays).update());
    }
    if (notificationDays > 0) {
      removed.put("notifications", jdbc.sql(
          "DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < now() - make_interval(days => :d)").param("d", notificationDays).update());
    }
    if (sessionDays > 0) {
      removed.put("user_sessions", jdbc.sql(
          "DELETE FROM user_sessions WHERE revoked_at IS NOT NULL AND revoked_at < now() - make_interval(days => :d)").param("d", sessionDays).update());
    }
    removed.forEach((table, count) -> { if (count > 0) log.info("Retention removed {} row(s) from {}", count, table); });
    return removed;
  }
}
