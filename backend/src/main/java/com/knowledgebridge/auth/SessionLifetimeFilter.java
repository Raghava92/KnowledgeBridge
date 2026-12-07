package com.knowledgebridge.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.time.Duration;
import java.util.function.LongSupplier;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Limits how long a server session lives, on top of the container's idle timeout. An administrator's session ends after a
 * short idle time and after a fixed total time; an ordinary person's ends after a (longer) total time. When the time is up the
 * session is destroyed on the server (there is no token to steal or to keep alive elsewhere) and the request answers 401 with
 * code "session-expired", which the app turns into the sign-in page.
 */
public class SessionLifetimeFilter extends OncePerRequestFilter {
  static final String STARTED = "kb.session.started";
  static final String LAST_SEEN = "kb.session.last";

  private final Duration adminIdle;
  private final Duration adminTotal;
  private final Duration userTotal;
  private final LongSupplier clock;

  public SessionLifetimeFilter(Duration adminIdle, Duration adminTotal, Duration userTotal, LongSupplier clock) {
    this.adminIdle = adminIdle;
    this.adminTotal = adminTotal;
    this.userTotal = userTotal;
    this.clock = clock;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    HttpSession session = request.getSession(false);
    if (session != null && authentication != null && authentication.getPrincipal() instanceof KbPrincipal principal) {
      long now = clock.getAsLong();
      boolean admin = "ADMIN".equals(principal.role());
      Object started = session.getAttribute(STARTED);
      Object last = session.getAttribute(LAST_SEEN);
      if (!(started instanceof Long)) { session.setAttribute(STARTED, now); started = now; }
      long idle = last instanceof Long l ? now - l : 0;
      long total = now - (Long) started;
      boolean over = total > (admin ? adminTotal : userTotal).toMillis() || (admin && idle > adminIdle.toMillis());
      if (over) {
        session.invalidate();
        SecurityContextHolder.clearContext();
        response.setStatus(HttpStatus.UNAUTHORIZED.value());
        response.setContentType("application/json");
        response.getWriter().write("{\"code\":\"session-expired\"}");
        return;
      }
      // Background polling must not keep an administrator's session alive: only a request a person made counts as activity.
      if (!"true".equals(request.getHeader("X-KB-Background"))) session.setAttribute(LAST_SEEN, now);
    }
    chain.doFilter(request, response);
  }
}
