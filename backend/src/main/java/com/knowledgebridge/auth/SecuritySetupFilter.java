package com.knowledgebridge.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Keeps two kinds of session inside the sign-in security screens:
 * <ul>
 * <li><b>Setup</b>: a person who signed in but has no second factor yet (authenticator or SMS) may only set one up.</li>
 * <li><b>Recovery</b>: a session opened with a backup code or the recovery e-mail may only repair sign-in methods, for
 * {@link #RECOVERY_MINUTES} minutes; after that it ends.</li>
 * </ul>
 * Everything else answers 403 with a code the app turns into the right screen.
 */
public class SecuritySetupFilter extends OncePerRequestFilter {
  public static final String RECOVERY_UNTIL = "kb.recovery.until";
  public static final int RECOVERY_MINUTES = 15;

  private final SecondFactorPolicy policy;

  public SecuritySetupFilter(SecondFactorPolicy policy) {
    this.policy = policy;
  }

  static boolean allowed(String path) {
    return path.equals("/api/session") || path.equals("/api/session/logout") || path.startsWith("/api/security/")
        || path.startsWith("/actuator/health");
  }

  /** The recovery state of this request's session: 0 none, 1 active, -1 expired. */
  static int recovery(HttpServletRequest request) {
    var session = request.getSession(false);
    if (session == null) return 0;
    Object until = session.getAttribute(RECOVERY_UNTIL);
    if (!(until instanceof Long millis)) return 0;
    return millis > System.currentTimeMillis() ? 1 : -1;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication != null && authentication.getPrincipal() instanceof KbPrincipal principal) {
      int recovery = recovery(request);
      if (recovery < 0) {
        var session = request.getSession(false);
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
        response.sendError(HttpServletResponse.SC_UNAUTHORIZED);
        return;
      }
      if (!allowed(request.getRequestURI())) {
        String reason = recovery > 0 ? "recovery-mode" : policy.needsEnrollment(principal.id()) ? "second-factor-required" : null;
        if (reason != null) {
          response.setStatus(HttpServletResponse.SC_FORBIDDEN);
          response.setContentType("application/json");
          response.getWriter().write("{\"code\":\"forbidden\",\"reason\":\"" + reason + "\"}");
          return;
        }
      }
    }
    chain.doFilter(request, response);
  }
}
