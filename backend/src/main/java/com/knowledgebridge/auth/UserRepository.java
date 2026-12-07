package com.knowledgebridge.auth;

import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsPasswordService;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository implements UserDetailsService, UserDetailsPasswordService {
  /** What the per-request check compares a live session against. */
  public record State(boolean enabled, int epoch, String role) {}

  private final JdbcClient jdbc;

  public UserRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<KbPrincipal> findByEmail(String email) {
    return jdbc.sql("""
        SELECT id, username, display_name, role, password_hash, session_epoch, enabled
          FROM users WHERE lower(username) = lower(:e) AND deleted_at IS NULL AND NOT frozen""")
        .param("e", email)
        .query((rs, i) -> new KbPrincipal(rs.getLong("id"), rs.getString("username"), rs.getString("display_name"),
            rs.getString("role"), rs.getString("password_hash"), rs.getInt("session_epoch"), rs.getBoolean("enabled"), false))
        .optional();
  }

  public Optional<KbPrincipal> findById(long id) {
    return jdbc.sql("""
        SELECT id, username, display_name, role, password_hash, session_epoch, enabled
          FROM users WHERE id = :id AND deleted_at IS NULL AND NOT frozen""")
        .param("id", id)
        .query((rs, i) -> new KbPrincipal(rs.getLong("id"), rs.getString("username"), rs.getString("display_name"),
            rs.getString("role"), rs.getString("password_hash"), rs.getInt("session_epoch"), rs.getBoolean("enabled"), false))
        .optional();
  }

  public Optional<State> state(long id) {
    // A person in Trash counts as disabled, which ends their sessions on the next request.
    return jdbc.sql("SELECT enabled AND deleted_at IS NULL AND NOT frozen, session_epoch, role FROM users WHERE id = :id").param("id", id)
        .query((rs, i) -> new State(rs.getBoolean(1), rs.getInt(2), rs.getString(3))).optional();
  }

  public List<String> groupsOf(long userId) {
    return jdbc.sql("""
        SELECT m.group_id FROM group_members m JOIN access_groups g ON g.id = m.group_id
         WHERE m.user_id = :u AND g.deleted_at IS NULL""").param("u", userId)
        .query(String.class).list();
  }

  public boolean exists(String email) {
    return findByEmail(email).isPresent();
  }

  public boolean isAdminEmail(String email) {
    return jdbc.sql("SELECT EXISTS (SELECT 1 FROM users WHERE lower(username) = lower(:e) AND role = 'ADMIN')")
        .param("e", email).query(Boolean.class).single();
  }

  public void touchLogin(long id) {
    jdbc.sql("UPDATE users SET last_login_at = now() WHERE id = :id").param("id", id).update();
  }

  public String passwordHash(long id) {
    return jdbc.sql("SELECT password_hash FROM users WHERE id = :id").param("id", id).query(String.class).single();
  }

  /** Ends every session of this account (they all fail their next request). */
  public void endSessions(long id) {
    jdbc.sql("UPDATE users SET session_epoch = session_epoch + 1 WHERE id = :id").param("id", id).update();
  }

  /** Stores a new hash and ends every existing session of this account. */
  public void setPassword(long id, String hash) {
    jdbc.sql("""
        UPDATE users SET password_hash = :h, session_epoch = session_epoch + 1, password_changed_at = now()
         WHERE id = :id""").param("h", hash).param("id", id).update();
  }

  /**
   * Replaces a hash with one from the current algorithm after a successful sign-in (same password, stronger hash). Sessions
   * stay open and the password-changed date stays, because the password itself is unchanged.
   */
  @Override
  public UserDetails updatePassword(UserDetails user, String upgradedHash) {
    jdbc.sql("UPDATE users SET password_hash = :h WHERE lower(username) = lower(:u)")
        .param("h", upgradedHash).param("u", user.getUsername()).update();
    return user;
  }

  @Override
  public UserDetails loadUserByUsername(String username) {
    return findByEmail(username).orElseThrow(() -> new UsernameNotFoundException("unknown user"));
  }
}
