package com.knowledgebridge.ops;

import java.lang.management.ManagementFactory;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * A lease in PostgreSQL that lets one server at a time run a scheduled job. Every server shares the database, so with
 * several servers behind a load balancer each job still runs once per schedule. A lease expires on its own, so a server
 * that dies mid-job blocks the job only until the lease ends. No transaction is held while the job runs.
 */
@Component
public class JobLock {
  /** The last run of one job, for the operations page. */
  public record Run(String job, Instant startedAt, Instant finishedAt, String result, boolean running) {}

  private final JdbcClient jdbc;
  private final String holder = ManagementFactory.getRuntimeMXBean().getName() + ":" + UUID.randomUUID();

  public JobLock(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Runs {@code work} when no other server holds the job's lease, and records its one-line result. Returns empty when the
   * job is already running elsewhere. A failure is recorded as "failed: " plus the exception type, never its message.
   */
  public Optional<String> runExclusive(String job, Duration lease, Supplier<String> work) {
    int taken = jdbc.sql("""
        INSERT INTO job_locks(name, holder, locked_until, last_started_at)
        VALUES (:job, :holder, now() + :lease * interval '1 second', now())
        ON CONFLICT (name) DO UPDATE SET holder = EXCLUDED.holder, locked_until = EXCLUDED.locked_until,
               last_started_at = EXCLUDED.last_started_at
         WHERE job_locks.locked_until < now()
        """).param("job", job).param("holder", holder).param("lease", lease.toSeconds()).update();
    if (taken == 0) return Optional.empty();
    String result;
    try {
      result = work.get();
    } catch (RuntimeException e) {
      result = "failed: " + e.getClass().getSimpleName();
    }
    String recorded = result == null ? "" : result.length() > 300 ? result.substring(0, 300) : result;
    jdbc.sql("""
        UPDATE job_locks SET locked_until = now(), last_finished_at = now(), last_result = :result
         WHERE name = :job AND holder = :holder
        """).param("job", job).param("holder", holder).param("result", recorded).update();
    return Optional.of(recorded);
  }

  /** The last run of every job that has run at least once. */
  public List<Run> runs() {
    return jdbc.sql("SELECT name, last_started_at, last_finished_at, last_result, locked_until > now() AS running "
            + "FROM job_locks ORDER BY name")
        .query((rs, i) -> new Run(rs.getString(1), instant(rs.getObject(2, OffsetDateTime.class)),
            instant(rs.getObject(3, OffsetDateTime.class)), rs.getString(4), rs.getBoolean(5)))
        .list();
  }

  private static Instant instant(OffsetDateTime value) {
    return value == null ? null : value.toInstant();
  }
}
