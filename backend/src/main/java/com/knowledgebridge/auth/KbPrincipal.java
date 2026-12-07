package com.knowledgebridge.auth;

import java.io.Serializable;
import java.util.Collection;
import java.util.List;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

/**
 * The signed-in user. {@code epoch} is the account's session epoch when the session was created; a password reset,
 * role change or disable bumps it in the database, which ends every older session on its next request.
 */
public record KbPrincipal(long id, String email, String name, String role, String passwordHash, int epoch,
    boolean enabled, boolean locked) implements UserDetails, Serializable {
  public KbPrincipal(long id, String email, String name, String role, String passwordHash) {
    this(id, email, name, role, passwordHash, 0, true, false);
  }

  public boolean isAdmin() {
    return "ADMIN".equals(role);
  }

  @Override public Collection<? extends GrantedAuthority> getAuthorities() {
    return List.of(new SimpleGrantedAuthority("ROLE_" + role));
  }
  @Override public String getPassword() { return passwordHash; }
  @Override public String getUsername() { return email; }
  @Override public boolean isEnabled() { return enabled; }
  @Override public boolean isAccountNonLocked() { return !locked; }
}
