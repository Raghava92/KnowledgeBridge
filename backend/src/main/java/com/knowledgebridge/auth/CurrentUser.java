package com.knowledgebridge.auth;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

public final class CurrentUser {
  private CurrentUser() {}

  public static KbPrincipal require() {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth == null || !(auth.getPrincipal() instanceof KbPrincipal principal)) {
      throw new IllegalStateException("No authenticated user");
    }
    return principal;
  }
}
