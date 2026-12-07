package com.knowledgebridge.auth;

import com.knowledgebridge.access.Rejected;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Replace the administrator from the sign-in page, for demo and evaluation installations where the person who created the
 * first administrator lost its e-mail address or password before setting up a second factor. Off unless the operator sets
 * {@code KB_SETUP_RECOVERY=true}; every request must carry {@code KB_SETUP_TOKEN}, which only someone with access to the
 * server's settings can read. Five wrong tokens lock this for 15 minutes. The old administrators go to Trash (sessions end at
 * once, nothing they own is touched), so an administrator can restore them later.
 */
@RestController
@RequestMapping("/api/setup")
class AdminRecoveryController {
  /** The login-attempts row that counts wrong setup tokens; not an address anyone can sign in with. */
  static final String LOCK_KEY = "setup-token@admin-recovery.invalid";

  private final JdbcClient jdbc;
  private final PasswordEncoder encoder;
  private final AuditService audit;
  private final LoginAttempts attempts;
  private final SetupGate gate;
  private final TransactionTemplate tx;

  AdminRecoveryController(JdbcClient jdbc, PasswordEncoder encoder, AuditService audit, LoginAttempts attempts, SetupGate gate,
      PlatformTransactionManager transactions) {
    this.jdbc = jdbc;
    this.encoder = encoder;
    this.audit = audit;
    this.attempts = attempts;
    this.gate = gate;
    this.tx = new TransactionTemplate(transactions);
  }

  /** A new administrator; {@code removeOthers} (default true) moves every other administrator to Trash. */
  public record Replacement(String email, String name, String password, String setupToken, Boolean removeOthers) {}

  /** Creates a new administrator and, unless told not to, moves the others to Trash. Not found while switched off. */
  @PostMapping("/replace-admin")
  ResponseEntity<Map<String, Object>> replace(@RequestBody Replacement body) {
    if (!gate.recoveryOffered()) return ResponseEntity.notFound().build();
    if (attempts.isLocked(LOCK_KEY)) throw new Rejected("setup-token-locked");
    if (!gate.tokenMatches(body.setupToken())) {
      // Counted outside any transaction, so the failure is kept even though the request is refused.
      attempts.recordFailure(LOCK_KEY, true);
      throw new Rejected("setup-token");
    }
    attempts.clear(LOCK_KEY);
    Map<String, Object> created = tx.execute(status -> create(body));
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  private Map<String, Object> create(Replacement body) {
    jdbc.sql("SELECT pg_advisory_xact_lock(hashtext('kb-first-admin'))").query((rs, i) -> 1).list();
    String email = body.email() == null ? "" : body.email().strip().toLowerCase(Locale.ROOT);
    if (!StartController.EMAIL.matcher(email).matches() || email.length() > 254) throw new Rejected("email");
    String name = body.name() == null || body.name().isBlank() ? email.substring(0, email.indexOf('@')) : body.name().strip();
    if (name.length() > 120) throw new Rejected("name");
    String password = body.password() == null ? "" : body.password();
    String violation = PasswordPolicy.violation(password, email);
    if (violation != null) throw new Rejected(violation);
    boolean taken = jdbc.sql("SELECT EXISTS (SELECT 1 FROM users WHERE username = :u)").param("u", email).query(Boolean.class).single();
    if (taken) throw new Rejected("email-taken");
    long id = jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :n, :p, 'ADMIN') RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(password)).query(Long.class).single();
    int removed = 0;
    if (!Boolean.FALSE.equals(body.removeOthers())) {
      removed = jdbc.sql("""
          UPDATE users SET deleted_at = now(), session_epoch = session_epoch + 1
           WHERE role = 'ADMIN' AND deleted_at IS NULL AND id <> :id""").param("id", id).update();
    }
    audit.record(id, "setup.replace-admin", email, "moved to Trash: " + removed);
    return Map.of("email", email, "removed", removed);
  }
}
