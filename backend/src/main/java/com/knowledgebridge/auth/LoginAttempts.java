package com.knowledgebridge.auth;

import java.util.Locale;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Repository;

/**
 * Failed-login counter per e-mail address. Unknown addresses are counted exactly like known ones, so neither the
 * "attempts left" number nor the lock reveals whether an account exists. A USER lock lasts until an administrator
 * unlocks it; an ADMIN lock expires after fifteen minutes so the workspace can never be locked out for good.
 */
@Repository
public class LoginAttempts {
  public static final int MAX_FAILURES = 5;
  /** Wrong one-time codes (authenticator, SMS, e-mail, backup) allowed before the account locks. */
  public static final int MAX_CODE_FAILURES = 10;
  static final int ADMIN_LOCK_MINUTES = 15;

  private final JdbcClient jdbc;

  public LoginAttempts(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  static String key(String email) {
    return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
  }

  public boolean isLocked(String email) {
    return jdbc.sql("SELECT EXISTS (SELECT 1 FROM login_attempts WHERE email = :e AND locked_until IS NOT NULL AND locked_until > now())")
        .param("e", key(email)).query(Boolean.class).single();
  }

  /** Counts one failure and returns the consecutive total; the fifth failure locks the address. */
  public int recordFailure(String email, boolean admin) {
    String e = key(email);
    int failures = jdbc.sql("""
        INSERT INTO login_attempts(email, failures, last_failure) VALUES (:e, 1, now())
        ON CONFLICT (email) DO UPDATE SET
          failures = CASE WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= now()
                          THEN 1 ELSE login_attempts.failures + 1 END,
          code_failures = CASE WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= now()
                               THEN 0 ELSE login_attempts.code_failures END,
          locked_until = CASE WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= now()
                              THEN NULL ELSE login_attempts.locked_until END,
          last_failure = now()
        RETURNING failures""").param("e", e).query(Integer.class).single();
    if (failures >= MAX_FAILURES) {
      jdbc.sql("""
          UPDATE login_attempts SET locked_until =
            CASE WHEN :admin THEN now() + make_interval(mins => :mins) ELSE 'infinity'::timestamptz END
          WHERE email = :e""").param("admin", admin).param("mins", ADMIN_LOCK_MINUTES).param("e", e).update();
    }
    return failures;
  }

  /** Counts one wrong one-time code; the tenth locks the address (an administrator lock still expires after fifteen minutes). */
  public int recordCodeFailure(String email, boolean admin) {
    String e = key(email);
    int failures = jdbc.sql("""
        INSERT INTO login_attempts(email, failures, code_failures, last_failure) VALUES (:e, 0, 1, now())
        ON CONFLICT (email) DO UPDATE SET
          code_failures = CASE WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= now()
                               THEN 1 ELSE login_attempts.code_failures + 1 END,
          failures = CASE WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= now()
                          THEN 0 ELSE login_attempts.failures END,
          locked_until = CASE WHEN login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= now()
                              THEN NULL ELSE login_attempts.locked_until END,
          last_failure = now()
        RETURNING code_failures""").param("e", e).query(Integer.class).single();
    if (failures >= MAX_CODE_FAILURES) {
      jdbc.sql("""
          UPDATE login_attempts SET locked_until =
            CASE WHEN :admin THEN now() + make_interval(mins => :mins) ELSE 'infinity'::timestamptz END
          WHERE email = :e""").param("admin", admin).param("mins", ADMIN_LOCK_MINUTES).param("e", e).update();
    }
    return failures;
  }

  /** A successful sign-in, an unlock or a password reset all start the count again. */
  public void clear(String email) {
    jdbc.sql("DELETE FROM login_attempts WHERE email = :e").param("e", key(email)).update();
  }

  /** Rows for addresses that are not accounts only exist to keep responses uniform; drop them after a day. */
  @Scheduled(initialDelay = 120_000, fixedDelay = 3_600_000)
  public void purgeStale() {
    jdbc.sql("""
        DELETE FROM login_attempts WHERE last_failure < now() - interval '1 day'
           AND NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.username) = login_attempts.email)""").update();
  }
}
