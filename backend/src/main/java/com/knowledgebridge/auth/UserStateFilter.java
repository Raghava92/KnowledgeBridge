package com.knowledgebridge.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Re-checks a signed-in account on every request. A disabled account, a changed role or a bumped session epoch
 * (password change or reset) ends the session immediately instead of waiting for it to expire.
 */
public class UserStateFilter extends OncePerRequestFilter {
  private final UserRepository users;

  public UserStateFilter(UserRepository users) {
    this.users = users;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication != null && authentication.getPrincipal() instanceof KbPrincipal principal) {
      var state = users.state(principal.id()).orElse(null);
      if (state == null || !state.enabled() || state.epoch() != principal.epoch() || !state.role().equals(principal.role())) {
        var session = request.getSession(false);
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
        response.sendError(HttpStatus.UNAUTHORIZED.value());
        return;
      }
    }
    chain.doFilter(request, response);
  }
}
