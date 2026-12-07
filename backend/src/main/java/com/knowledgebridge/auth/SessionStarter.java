package com.knowledgebridge.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;

/** The one place that turns a fully verified sign-in into a server session (new session id, counters reset). */
@Component
public class SessionStarter {
  private final SecurityContextRepository repository;
  private final UserRepository users;
  private final LoginAttempts attempts;

  public SessionStarter(SecurityContextRepository repository, UserRepository users, LoginAttempts attempts) {
    this.repository = repository;
    this.users = users;
    this.attempts = attempts;
  }

  public void start(KbPrincipal principal, Authentication authentication, HttpServletRequest request,
      HttpServletResponse response) {
    attempts.clear(principal.email());
    users.touchLogin(principal.id());
    request.getSession(true);
    request.changeSessionId();
    SecurityContext context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(authentication);
    SecurityContextHolder.setContext(context);
    repository.saveContext(context, request, response);
  }

  /** A session opened by recovery: it may only repair sign-in methods and ends after a short time. */
  public void startRecovery(KbPrincipal principal, HttpServletRequest request, HttpServletResponse response) {
    start(principal, request, response);
    request.getSession().setAttribute(SecuritySetupFilter.RECOVERY_UNTIL,
        System.currentTimeMillis() + SecuritySetupFilter.RECOVERY_MINUTES * 60_000L);
  }

  public void start(KbPrincipal principal, HttpServletRequest request, HttpServletResponse response) {
    start(principal, UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.getAuthorities()),
        request, response);
  }
}
