package com.knowledgebridge.access;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.auth.LoginAttempts;
import com.knowledgebridge.auth.PasswordPolicy;
import com.knowledgebridge.web.NotFoundException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * User administration. Every change that affects what an account may do bumps its session epoch, so it takes effect
 * on the account's next request. An administrator cannot lock the workspace out: the last enabled ADMIN cannot be
 * disabled, demoted or deleted, and nobody can disable, demote or delete their own account.
 */
@Service
public class AccessAdminService {
  private static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]{1,189}\\.[^@\\s]{2,}$");

  @JsonInclude(JsonInclude.Include.NON_NULL)
  /** {@code frozen}: no sign-in method works until an administrator unfreezes the account; {@code source}: manual or domain. */
  public record UserView(String id, String email, String name, String role, boolean enabled, boolean locked,
      List<String> groups, String createdAt, String lastLoginAt, boolean frozen, String source) {}

  public record Input(String email, String name, String role, Boolean enabled, List<String> groups, String password) {
    @Override
    public String toString() {
      return "Input[" + email + "]"; // the password must never reach a log line
    }
  }

  private final JdbcClient jdbc;
  private final PasswordEncoder encoder;
  private final AuditService audit;
  private final LoginAttempts attempts;
  private final com.knowledgebridge.auth.SecurityStore security;

  public AccessAdminService(JdbcClient jdbc, PasswordEncoder encoder, AuditService audit, LoginAttempts attempts,
      com.knowledgebridge.auth.SecurityStore security) {
    this.security = security;
    this.jdbc = jdbc;
    this.encoder = encoder;
    this.audit = audit;
    this.attempts = attempts;
  }

  private UserView map(ResultSet rs, int i) throws SQLException {
    long id = rs.getLong("id");
    List<String> groups = jdbc.sql("""
        SELECT m.group_id FROM group_members m JOIN access_groups g ON g.id = m.group_id
         WHERE m.user_id = :u AND g.deleted_at IS NULL ORDER BY m.group_id""")
        .param("u", id).query(String.class).list();
    OffsetDateTime last = rs.getObject("last_login_at", OffsetDateTime.class);
    return new UserView(Long.toString(id), rs.getString("username"), rs.getString("display_name"), rs.getString("role"),
        rs.getBoolean("enabled"), rs.getBoolean("locked"), groups,
        rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(), last == null ? null : last.toInstant().toString(),
        rs.getBoolean("frozen"), rs.getString("source"));
  }

  private static final String SELECT = """
      SELECT u.id, u.username, u.display_name, u.role, u.enabled, u.created_at, u.last_login_at, u.frozen, u.source,
             EXISTS (SELECT 1 FROM login_attempts la WHERE la.email = lower(u.username)
                      AND la.locked_until IS NOT NULL AND la.locked_until > now()) AS locked
        FROM users u""";

  public List<UserView> users() {
    return jdbc.sql(SELECT + " WHERE u.deleted_at IS NULL ORDER BY u.display_name, u.id").query(this::map).list();
  }

  /** An active person; a person in Trash is "not found" for every operation except restore and permanent delete. */
  UserView view(long id) {
    return jdbc.sql(SELECT + " WHERE u.id = :id AND u.deleted_at IS NULL").param("id", id).query(this::map).optional().orElseThrow(NotFoundException::new);
  }

  private UserView anyView(long id) {
    return jdbc.sql(SELECT + " WHERE u.id = :id").param("id", id).query(this::map).optional().orElseThrow(NotFoundException::new);
  }

  private Set<String> validGroups(List<String> requested) {
    Set<String> known = new LinkedHashSet<>(jdbc.sql("SELECT id FROM access_groups WHERE deleted_at IS NULL").query(String.class).list());
    Set<String> chosen = new LinkedHashSet<>(requested == null ? List.of() : requested);
    if (!known.containsAll(chosen)) throw new Rejected("unknown-group");
    chosen.remove(AccessService.ALL_GROUP); // everyone is implicitly in kb-all
    return chosen;
  }

  private static String cleanName(String name) {
    String value = name == null ? "" : name.strip();
    if (value.isEmpty() || value.length() > 120) throw new Rejected("name");
    return value;
  }

  private static String role(String role) {
    if (!"ADMIN".equals(role) && !"USER".equals(role)) throw new Rejected("role");
    return role;
  }

  @Transactional
  public UserView create(KbPrincipal actor, Input in) {
    String email = in.email() == null ? "" : in.email().strip();
    if (!EMAIL.matcher(email).matches() || email.length() > 254) throw new Rejected("email");
    if (jdbc.sql("SELECT count(*) FROM users WHERE lower(username) = lower(:e)").param("e", email).query(Long.class).single() > 0) {
      throw new Rejected("email-in-use");
    }
    String violation = PasswordPolicy.violation(in.password(), email);
    if (violation != null) throw new Rejected(violation);
    Set<String> groups = validGroups(in.groups());
    long id = jdbc.sql("""
        INSERT INTO users(username, display_name, password_hash, role, enabled, password_changed_at)
        VALUES (:e, :n, :p, :r, :en, now()) RETURNING id""")
        .param("e", email).param("n", cleanName(in.name())).param("p", encoder.encode(in.password()))
        .param("r", role(in.role() == null ? "USER" : in.role())).param("en", in.enabled() == null || in.enabled())
        .query(Long.class).single();
    replaceGroups(id, groups);
    jdbc.sql("DELETE FROM access_revoked WHERE email = lower(:e)").param("e", email).update();
    audit.record(actor.id(), "user.create", email, "role=" + in.role());
    return view(id);
  }

  @Transactional
  public UserView update(KbPrincipal actor, long id, Input in) {
    UserView before = view(id);
    String newRole = role(in.role() == null ? before.role() : in.role());
    boolean enabled = in.enabled() == null ? before.enabled() : in.enabled();
    boolean self = id == actor.id();
    if (self && (!enabled || !newRole.equals(before.role()))) throw new Rejected("cannot-change-own-access");
    boolean removesAdmin = "ADMIN".equals(before.role()) && before.enabled() && (!"ADMIN".equals(newRole) || !enabled);
    if (removesAdmin && enabledAdmins() <= 1) throw new Rejected("last-admin");
    Set<String> groups = validGroups(in.groups() == null ? before.groups() : in.groups());
    boolean accessChanged = !newRole.equals(before.role()) || enabled != before.enabled();
    jdbc.sql("""
        UPDATE users SET display_name = :n, role = :r, enabled = :en,
               session_epoch = session_epoch + CASE WHEN :changed THEN 1 ELSE 0 END WHERE id = :id""")
        .param("n", cleanName(in.name() == null ? before.name() : in.name())).param("r", newRole).param("en", enabled)
        .param("changed", accessChanged).param("id", id).update();
    boolean groupsChanged = !new LinkedHashSet<>(before.groups()).equals(groups);
    if (groupsChanged) replaceGroups(id, groups);
    audit.record(actor.id(), "user.update", before.email(),
        "role=" + newRole + " enabled=" + enabled + (groupsChanged ? " groups=" + groups : ""));
    return view(id);
  }

  /** An admin sets a new password for someone else; their sessions end at once and the change is audited. */
  @Transactional
  public void resetPassword(KbPrincipal actor, long id, String password) {
    UserView target = view(id);
    String violation = PasswordPolicy.violation(password, target.email());
    if (violation != null) throw new Rejected(violation);
    jdbc.sql("UPDATE users SET password_hash = :h, session_epoch = session_epoch + 1, password_changed_at = now() WHERE id = :id")
        .param("h", encoder.encode(password)).param("id", id).update();
    attempts.clear(target.email());
    audit.record(actor.id(), "user.password-reset", target.email(), null);
  }

  public UserView unlock(KbPrincipal actor, long id) {
    UserView target = view(id);
    attempts.clear(target.email());
    audit.record(actor.id(), "user.unlock", target.email(), null);
    return view(id);
  }

  /** Ends every session of the account without changing anything else. */
  /**
   * For a person who lost everything: removes their authenticator, phone, recovery e-mail, passkeys and backup codes,
   * turns password sign-in back on and ends their sessions. They then sign in with their password and set up again.
   */
  public UserView resetSecurity(KbPrincipal actor, long id) {
    if (actor.id() == id) throw new Rejected("cannot-change-own-access");
    UserView target = view(id);
    security.resetAll(id);
    jdbc.sql("UPDATE users SET session_epoch = session_epoch + 1 WHERE id = :id").param("id", id).update();
    attempts.clear(target.email());
    audit.record(actor.id(), "user.security-reset", target.email(), null);
    return view(id);
  }

  public UserView signOutEverywhere(KbPrincipal actor, long id) {
    UserView target = view(id);
    jdbc.sql("UPDATE users SET session_epoch = session_epoch + 1 WHERE id = :id").param("id", id).update();
    audit.record(actor.id(), "user.sign-out", target.email(), null);
    return view(id);
  }

  /**
   * Freezes or unfreezes an account. Frozen: every session ends at once and no sign-in method works (password, e-mail or SMS
   * code, passkey, authenticator, backup code or recovery e-mail), because sign-in never finds the account. Unfrozen: the
   * person can sign in again with their existing methods. An administrator cannot freeze themselves or the last active
   * administrator.
   */
  public UserView freeze(KbPrincipal actor, long id, boolean frozen) {
    UserView target = view(id);
    if (frozen && actor.id() == id) throw new Rejected("self");
    if (frozen && "ADMIN".equals(target.role()) && target.enabled() && !target.frozen() && enabledAdmins() <= 1) throw new Rejected("last-admin");
    jdbc.sql("UPDATE users SET frozen = :f, session_epoch = session_epoch + 1 WHERE id = :id").param("f", frozen).param("id", id).update();
    audit.record(actor.id(), frozen ? "user.freeze" : "user.unfreeze", target.email(), null);
    return view(id);
  }

  public record TrashedUser(String id, String email, String name, String role, String trashedAt, String purgeAt, long documents) {}

  /** People in Trash, newest first. {@code retentionDays} is the workspace Trash setting shared with Knowledge. */
  public List<TrashedUser> trashedUsers(int retentionDays) {
    return jdbc.sql("""
        SELECT u.id, u.username, u.display_name, u.role, u.deleted_at,
               (SELECT count(*) FROM documents d WHERE d.owner_id = u.id) AS documents
          FROM users u WHERE u.deleted_at IS NOT NULL ORDER BY u.deleted_at DESC""")
        .query((rs, i) -> {
          OffsetDateTime at = rs.getObject("deleted_at", OffsetDateTime.class);
          return new TrashedUser(Long.toString(rs.getLong("id")), rs.getString("username"), rs.getString("display_name"),
              rs.getString("role"), at.toInstant().toString(), at.plusDays(retentionDays).toInstant().toString(), rs.getLong("documents"));
        }).list();
  }

  /**
   * Moves the account to Trash: sign-in and every session stop at once, the person disappears from pickers and group
   * lists, and nothing they own is touched, so Restore brings everything back. The e-mail address stays reserved.
   */
  @Transactional
  public void trash(KbPrincipal actor, long id) {
    UserView target = view(id);
    if (id == actor.id()) throw new Rejected("cannot-delete-yourself");
    if ("ADMIN".equals(target.role()) && target.enabled() && enabledAdmins() <= 1) throw new Rejected("last-admin");
    jdbc.sql("UPDATE users SET deleted_at = now(), session_epoch = session_epoch + 1 WHERE id = :id").param("id", id).update();
    audit.record(actor.id(), "user.trash", target.email(), null);
  }

  @Transactional
  public UserView restore(KbPrincipal actor, long id) {
    UserView target = anyView(id);
    boolean trashed = jdbc.sql("SELECT deleted_at IS NOT NULL FROM users WHERE id = :id").param("id", id).query(Boolean.class).single();
    if (!trashed) throw new NotFoundException();
    jdbc.sql("UPDATE users SET deleted_at = NULL, session_epoch = session_epoch + 1 WHERE id = :id").param("id", id).update();
    attempts.clear(target.email());
    audit.record(actor.id(), "user.restore", target.email(), null);
    return view(id);
  }

  /**
   * Permanently deletes the account after the exact e-mail is typed back. What the person owned (documents, review
   * assignments, requests) moves to the administrator doing the deletion; usage
   * history is kept without a name.
   */
  @Transactional
  public void delete(KbPrincipal actor, long id, String confirmEmail) {
    UserView target = anyView(id);
    if (id == actor.id()) throw new Rejected("cannot-delete-yourself");
    if (confirmEmail == null || !confirmEmail.strip().equalsIgnoreCase(target.email())) throw new Rejected("confirmation");
    boolean inTrash = jdbc.sql("SELECT deleted_at IS NOT NULL FROM users WHERE id = :id").param("id", id).query(Boolean.class).single();
    if (!inTrash && "ADMIN".equals(target.role()) && target.enabled() && enabledAdmins() <= 1) throw new Rejected("last-admin");
    purge(id, actor.id(), target.email());
    audit.record(actor.id(), "user.delete", target.email(), "content reassigned to " + actor.email());
  }

  /** Deletes people who have been in Trash longer than the retention period; their content moves to the oldest administrator. */
  @Transactional
  public int purgeExpired(int retentionDays) {
    List<Long> expired = jdbc.sql("SELECT id FROM users WHERE deleted_at IS NOT NULL AND deleted_at < now() - make_interval(days => :d)")
        .param("d", retentionDays).query(Long.class).list();
    if (expired.isEmpty()) return 0;
    Long heir = jdbc.sql("SELECT id FROM users WHERE role = 'ADMIN' AND enabled AND deleted_at IS NULL ORDER BY id LIMIT 1")
        .query(Long.class).optional().orElse(null);
    if (heir == null) return 0; // never delete content with nobody to hand it to
    for (long id : expired) {
      String email = anyView(id).email();
      purge(id, heir, email);
      audit.record(null, "user.purge", email, "retention elapsed; content reassigned to user " + heir);
    }
    return expired.size();
  }

  private void purge(long id, long heir, String email) {
    jdbc.sql("UPDATE documents SET owner_id = :to WHERE owner_id = :id").param("to", heir).param("id", id).update();
    jdbc.sql("UPDATE source_reviews SET owner_id = :to WHERE owner_id = :id").param("to", heir).param("id", id).update();
    jdbc.sql("UPDATE knowledge_requests SET assignee_id = :to WHERE assignee_id = :id").param("to", heir).param("id", id).update();
    jdbc.sql("UPDATE knowledge_requests SET created_by = :to WHERE created_by = :id").param("to", heir).param("id", id).update();
    jdbc.sql("UPDATE usage_events SET user_id = NULL WHERE user_id = :id").param("id", id).update();
    jdbc.sql("DELETE FROM users WHERE id = :id").param("id", id).update();
    // access_revoked keeps allowed e-mail domains from recreating this address; adding the person manually clears it.
    jdbc.sql("INSERT INTO access_revoked(email) VALUES (lower(:e)) ON CONFLICT DO NOTHING").param("e", email).update();
    attempts.clear(email);
  }

  private long enabledAdmins() {
    return jdbc.sql("SELECT count(*) FROM users WHERE role = 'ADMIN' AND enabled AND NOT frozen AND deleted_at IS NULL").query(Long.class).single();
  }

  private void replaceGroups(long id, Set<String> groups) {
    // Memberships in groups that are in Trash are kept, so restoring a group restores who could read it.
    jdbc.sql("DELETE FROM group_members WHERE user_id = :u AND group_id IN (SELECT id FROM access_groups WHERE deleted_at IS NULL)")
        .param("u", id).update();
    for (String group : groups) {
      jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES (:g, :u)").param("g", group).param("u", id).update();
    }
  }
}
