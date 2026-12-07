package com.knowledgebridge.auth;

import com.knowledgebridge.access.AccessDomains;
import com.knowledgebridge.access.Rejected;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The ways into a new installation, shown on the sign-in page before anyone is signed in.
 * <ul>
 *   <li>First administrator: while the workspace has no administrator, one request creates it. In the prod profile the
 *       request must carry {@code KB_SETUP_TOKEN} (set by the operator), so a fresh server cannot be claimed by whoever reaches
 *       it first.</li>
 *   <li>Demo sign-in (development only): with the dev profile and {@code KB_DEMO_LOGIN=true}, one click signs in as the seeded
 *       administrator or user, without a password reaching the browser. The production guard refuses this setting.</li>
 *   <li>Replace the administrator (demo installations): with {@code KB_SETUP_RECOVERY=true} and the setup token, a new
 *       administrator can be created from the sign-in page and the old ones moved to Trash ({@link AdminRecoveryController}).</li>
 *   <li>Create account: offered when an administrator opened sign-up or allowed an e-mail domain; the account itself is
 *       created by the e-mail-code sign-in ({@link AccessDomains}).</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/setup")
class StartController {
  static final String DEMO_ADMIN = "admin@knowledgebridge.local";
  static final String DEMO_USER = "user@knowledgebridge.local";
  static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]{1,189}\\.[^@\\s]{2,63}$");

  private final JdbcClient jdbc;
  private final PasswordEncoder encoder;
  private final AuditService audit;
  private final AccessDomains domains;
  private final UserRepository users;
  private final SessionStarter starter;
  private final CodeDelivery delivery;
  private final SetupGate gate;

  StartController(JdbcClient jdbc, PasswordEncoder encoder, AuditService audit, AccessDomains domains, UserRepository users,
      SessionStarter starter, CodeDelivery delivery, SetupGate gate) {
    this.jdbc = jdbc;
    this.encoder = encoder;
    this.audit = audit;
    this.domains = domains;
    this.users = users;
    this.starter = starter;
    this.delivery = delivery;
    this.gate = gate;
  }

  /** What the sign-in page can offer right now. */
  @GetMapping
  Map<String, Object> status() {
    Map<String, Object> out = new LinkedHashMap<>();
    boolean needsAdmin = adminCount() == 0;
    out.put("firstAdmin", needsAdmin && (!gate.production() || gate.hasToken()));
    out.put("setupTokenRequired", needsAdmin && gate.hasToken());
    out.put("adminRecovery", !needsAdmin && gate.recoveryOffered());
    out.put("signUp", domains.signUpOffered() && delivery.emailAvailable());
    out.put("demo", gate.demo() ? List.of(Map.of("role", "ADMIN", "label", "Demo administrator"), Map.of("role", "USER", "label", "Demo user"))
        : List.of());
    return out;
  }

  public record FirstAdmin(String email, String name, String password, String setupToken) {}

  /** Creates the first administrator; refused once any administrator exists, and in production without the setup token. */
  @PostMapping("/first-admin")
  @Transactional
  ResponseEntity<Map<String, Object>> firstAdmin(@RequestBody FirstAdmin body) {
    // One request at a time: two people racing on a fresh server cannot both become the first administrator.
    jdbc.sql("SELECT pg_advisory_xact_lock(hashtext('kb-first-admin'))").query((rs, i) -> 1).list();
    if (adminCount() > 0) throw new Rejected("already-set-up");
    if (gate.production() && !gate.hasToken()) throw new Rejected("setup-token-not-configured");
    if (gate.hasToken() && !gate.tokenMatches(body.setupToken())) throw new Rejected("setup-token");
    String email = body.email() == null ? "" : body.email().strip().toLowerCase(Locale.ROOT);
    if (!EMAIL.matcher(email).matches() || email.length() > 254) throw new Rejected("email");
    String name = body.name() == null || body.name().isBlank() ? email.substring(0, email.indexOf('@')) : body.name().strip();
    if (name.length() > 120) throw new Rejected("name");
    String password = body.password() == null ? "" : body.password();
    String violation = PasswordPolicy.violation(password, email);
    if (violation != null) throw new Rejected(violation);
    if (users.exists(email)) throw new Rejected("email-taken");
    long id = jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :n, :p, 'ADMIN') RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(password)).query(Long.class).single();
    audit.record(id, "setup.first-admin", email, null);
    return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("email", email));
  }

  /** Development only: signs in as the seeded demo administrator or member. */
  @PostMapping("/demo/{role}")
  ResponseEntity<Map<String, Object>> demo(@PathVariable String role, HttpServletRequest request, HttpServletResponse response) {
    if (!gate.demo()) return ResponseEntity.notFound().build();
    String email = "admin".equalsIgnoreCase(role) ? DEMO_ADMIN : "user".equalsIgnoreCase(role) ? DEMO_USER : null;
    if (email == null) return ResponseEntity.notFound().build();
    KbPrincipal principal = users.findByEmail(email).filter(KbPrincipal::enabled).orElseThrow(() -> new Rejected("demo-not-seeded"));
    starter.start(principal, request, response);
    audit.record(principal.id(), "login.demo", email, null);
    return ResponseEntity.ok(Map.of("email", email));
  }

  private long adminCount() {
    return jdbc.sql("SELECT count(*) FROM users WHERE role = 'ADMIN' AND deleted_at IS NULL").query(Long.class).single();
  }
}
