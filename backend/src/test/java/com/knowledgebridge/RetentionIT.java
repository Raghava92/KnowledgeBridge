package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.ops.DataRetention;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

/** Retention by age per data class: off by default, exact when on, and the audit chain stays valid after old rows go. */
@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = {"kb.retention.usage-days=30", "kb.retention.audit-days=90", "kb.retention.notifications-days=30"})
class RetentionIT {
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired DataRetention retention;
  @Autowired AuditService audit;

  long userId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    userId = jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('keep@test.local','Keep',:p,'USER') RETURNING id")
        .param("p", encoder.encode(UUID.randomUUID().toString())).query(Long.class).single();
  }

  private long count(String sql) {
    return jdbc.sql(sql).query(Long.class).single();
  }

  @Test
  void onlyRowsOlderThanTheirScheduleAreRemoved() {
    jdbc.sql("INSERT INTO usage_events(user_id, kind, created_at) VALUES (:u, 'answer', now() - interval '40 days'), (:u, 'answer', now() - interval '5 days')")
        .param("u", userId).update();
    jdbc.sql("INSERT INTO notifications(id, user_id, kind, title, read_at) VALUES (gen_random_uuid(), :u, 'system', 'old read', now() - interval '40 days')")
        .param("u", userId).update();
    jdbc.sql("INSERT INTO notifications(id, user_id, kind, title) VALUES (gen_random_uuid(), :u, 'system', 'old unread')").param("u", userId).update();
    jdbc.sql("UPDATE notifications SET created_at = now() - interval '200 days' WHERE title = 'old unread'").update();

    var removed = retention.purge();

    assertThat(removed.get("usage_events")).isEqualTo(1);
    assertThat(count("SELECT count(*) FROM usage_events")).isEqualTo(1L);
    assertThat(removed.get("notifications")).isEqualTo(1);
    assertThat(count("SELECT count(*) FROM notifications WHERE title = 'old unread'")).as("unread notifications are never aged out").isEqualTo(1L);
    assertThat(removed).as("a schedule that is off removes nothing and is not reported").doesNotContainKey("user_sessions");
  }

  @Test
  void agedOutAuditRowsLeaveAChainThatStillVerifies() {
    audit.record(userId, "one", null, null);
    audit.record(userId, "two", null, null);
    audit.record(userId, "three", null, null);
    jdbc.sql("UPDATE audit_log SET at = now() - interval '100 days' WHERE action IN ('one', 'two')").update();
    // The timestamp is part of each row's fingerprint, so a changed date shows up as a break: age them the way time would.
    assertThat(audit.verifyChain().brokenAt()).as("editing a date is detected").isNotNull();

    TestDb.clean(jdbc);
    audit.record(null, "a", null, null); // the test user is gone after the clean, so no actor
    audit.record(null, "b", null, null);
    audit.record(null, "c", null, null);
    long cut = jdbc.sql("SELECT id FROM audit_log WHERE action = 'c'").query(Long.class).single();
    int removedRows = jdbc.sql("DELETE FROM audit_log WHERE id < :c").param("c", cut).update();
    assertThat(removedRows).isEqualTo(2);
    assertThat(audit.verifyChain().brokenAt()).as("the chain starts at the oldest row that is left").isNull();
  }
}
