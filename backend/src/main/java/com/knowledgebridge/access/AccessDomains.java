package com.knowledgebridge.access;

import com.knowledgebridge.web.AppSettings;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Self-service access for an organization: people whose e-mail address is at an allowed domain ("example.com") get an
 * account the first time they prove they own the address with an e-mail sign-in code. They join as USER with the groups
 * of the matching rule. Administrators are never created this way, and an address that already has an account in any
 * state (active, disabled, frozen or in Trash) is never created again, so a frozen or removed person stays out.
 */
@Component
public class AccessDomains {
  /** One allowed domain and the groups its people join. */
  public record Rule(String domain, List<String> groups) {}

  static final String KEY = "access_domains";
  static final int MAX_RULES = 50;
  private static final Pattern DOMAIN = Pattern.compile("^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$");
  private static final SecureRandom RANDOM = new SecureRandom();

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final PasswordEncoder encoder;
  private final AuditService audit;

  public AccessDomains(JdbcClient jdbc, ObjectMapper mapper, PasswordEncoder encoder, AuditService audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.encoder = encoder;
    this.audit = audit;
  }

  /** The saved rules; none when nothing is set or the setting cannot be read. */
  public List<Rule> rules() {
    String json = AppSettings.get(jdbc, KEY).orElse("[]");
    try {
      return mapper.readValue(json, new TypeReference<List<Rule>>() {});
    } catch (JacksonException e) {
      return List.of();
    }
  }

  /** Replaces the rules. Domains are lower-cased and must be valid host names; groups must exist; at most 50 rules. */
  public List<Rule> save(KbPrincipal actor, List<Rule> requested) {
    List<Rule> clean = new ArrayList<>();
    Set<String> seen = new LinkedHashSet<>();
    Set<String> known = new LinkedHashSet<>(jdbc.sql("SELECT id FROM access_groups WHERE deleted_at IS NULL").query(String.class).list());
    for (Rule rule : requested == null ? List.<Rule>of() : requested) {
      String domain = rule.domain() == null ? "" : rule.domain().strip().toLowerCase(Locale.ROOT).replaceFirst("^@", "");
      if (!DOMAIN.matcher(domain).matches()) throw new Rejected("domain");
      if (!seen.add(domain)) continue;
      List<String> groups = rule.groups() == null ? List.of() : rule.groups().stream().distinct().toList();
      if (!known.containsAll(groups)) throw new Rejected("unknown-group");
      clean.add(new Rule(domain, groups.stream().filter(group -> !AccessService.ALL_GROUP.equals(group)).toList()));
    }
    if (clean.size() > MAX_RULES) throw new Rejected("too-many-domains");
    try {
      AppSettings.put(jdbc, KEY, mapper.writeValueAsString(clean));
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
    audit.record(actor.id(), "access.domains", String.join(",", seen), clean.size() + " rule(s)");
    return clean;
  }

  /** The rule for this address's domain (exact match, no subdomains); with open sign-up, any address joins with no extra group. */
  public Optional<Rule> match(String email) {
    if (email == null) return Optional.empty();
    int at = email.lastIndexOf('@');
    if (at < 1 || at == email.length() - 1) return Optional.empty();
    String domain = email.substring(at + 1).strip().toLowerCase(Locale.ROOT);
    Optional<Rule> rule = rules().stream().filter(item -> item.domain().equals(domain)).findFirst();
    if (rule.isPresent() || !openSignUp()) return rule;
    return DOMAIN.matcher(domain).matches() ? Optional.of(new Rule(domain, List.of())) : Optional.empty();
  }

  static final String OPEN_SIGN_UP = "access_open_sign_up";

  /**
   * Whether anyone may create an account by proving their address with an e-mail code (off by default). New accounts are
   * always USER; administrators are never created this way.
   */
  public boolean openSignUp() {
    return AppSettings.flag(jdbc, OPEN_SIGN_UP, false);
  }

  public boolean setOpenSignUp(KbPrincipal actor, boolean open) {
    AppSettings.put(jdbc, OPEN_SIGN_UP, Boolean.toString(open));
    audit.record(actor.id(), "access.sign-up", open ? "open" : "closed", null);
    return open;
  }

  /** True when the sign-in page should offer to create an account: open sign-up or at least one allowed domain. */
  public boolean signUpOffered() {
    return openSignUp() || !rules().isEmpty();
  }

  /** True when this address may get an account on first sign-in: an allowed domain and no account of any kind yet. */
  public boolean canProvision(String email) {
    return match(email).isPresent() && !exists(email);
  }

  private boolean exists(String email) {
    return jdbc.sql("""
        SELECT EXISTS (SELECT 1 FROM users WHERE lower(username) = lower(:e))
            OR EXISTS (SELECT 1 FROM access_revoked WHERE email = lower(:e))""").param("e", email.strip())
        .query(Boolean.class).single();
  }

  /**
   * Creates the account of a person who has just proved they own {@code email} with an e-mail code. Returns its id, or
   * empty when the address is no longer eligible (the rule was removed, or an account appeared in the meantime).
   */
  @Transactional
  public Optional<Long> provision(String email) {
    Optional<Rule> rule = match(email);
    if (rule.isEmpty() || exists(email)) return Optional.empty();
    String address = email.strip();
    String local = address.substring(0, address.lastIndexOf('@')).replaceAll("[._-]+", " ").strip();
    String name = local.isEmpty() ? address : Character.toUpperCase(local.charAt(0)) + local.substring(1);
    byte[] secret = new byte[32];
    RANDOM.nextBytes(secret);
    // Nobody knows this password: the person signs in with e-mail codes until they choose one in Security settings.
    long id = jdbc.sql("""
        INSERT INTO users(username, display_name, password_hash, role, enabled, source)
        VALUES (:e, :n, :p, 'USER', TRUE, 'domain') RETURNING id""")
        .param("e", address).param("n", name.length() > 120 ? name.substring(0, 120) : name)
        .param("p", encoder.encode(Base64.getEncoder().encodeToString(secret))).query(Long.class).single();
    for (String group : rule.get().groups()) {
      jdbc.sql("""
          INSERT INTO group_members(group_id, user_id)
          SELECT :g, :u WHERE EXISTS (SELECT 1 FROM access_groups WHERE id = :g AND deleted_at IS NULL) ON CONFLICT DO NOTHING""")
          .param("g", group).param("u", id).update();
    }
    audit.record(id, "user.create.domain", address, rule.get().domain());
    return Optional.of(id);
  }
}
