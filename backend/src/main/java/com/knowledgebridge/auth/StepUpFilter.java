package com.knowledgebridge.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.function.LongPredicate;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Sensitive administrator actions (changing a model key, deleting data for good) need a recent password check on top of the
 * session. The check opens a short window ({@link #WINDOW_MINUTES}) in this session only; outside it the action answers 403
 * with code "step-up-required" and the app asks for the password and repeats the action.
 */
public class StepUpFilter extends OncePerRequestFilter {
  static final String UNTIL = "kb.stepup.until";
  public static final long WINDOW_MINUTES = 10;

  private record Rule(String method, Pattern path) {}

  private static final List<Rule> SENSITIVE = List.of(
      new Rule("POST", Pattern.compile("^/api/admin/models$")),
      new Rule("PUT", Pattern.compile("^/api/admin/models/(?!order$|default-policy$)[^/]+$")), // a model's own settings and key
      new Rule("DELETE", Pattern.compile("^/api/admin/models/[^/]+/permanent$")),
      new Rule("DELETE", Pattern.compile("^/api/admin/users/[^/]+$")),
      new Rule("DELETE", Pattern.compile("^/api/admin/groups/[^/]+$")),
      new Rule("DELETE", Pattern.compile("^/api/admin/trash(/.*)?$")),
      new Rule("DELETE", Pattern.compile("^/api/trash(/.*)?$")),
      new Rule("GET", Pattern.compile("^/api/admin/personal-data/[^/]+$")),
      new Rule("POST", Pattern.compile("^/api/admin/personal-data/[^/]+/erase$")),
      new Rule("PUT", Pattern.compile("^/api/admin/data-policy/.+$")),
      new Rule("PUT", Pattern.compile("^/api/admin/security/step-up$")));

  private final LongSupplier clock;
  private final boolean enabled;
  private final LongPredicate usesPassword;
  private final BooleanSupplier required;

  /**
   * @param enabled false only in the test profile (production refuses it)
   * @param usesPassword whether this person can prove themselves with a password. Anyone else (passkey or e-mail code only)
   *     cannot type one, so for them a sign-in within the window counts as the proof; after that they sign in again.
   */
  public StepUpFilter(LongSupplier clock, boolean enabled, LongPredicate usesPassword) {
    this(clock, enabled, usesPassword, () -> true);
  }

  /**
   * As above, with the workspace switch ({@link StepUpSettings}): when an administrator turned the re-check off, sensitive
   * actions go through without it. Read only for a sensitive request.
   */
  public StepUpFilter(LongSupplier clock, boolean enabled, LongPredicate usesPassword, BooleanSupplier required) {
    this.clock = clock;
    this.enabled = enabled;
    this.usesPassword = usesPassword;
    this.required = required;
  }

  /** Seconds left in the window that starts at sign-in (0 when the session is older than the window or has no start time). */
  public static long freshSignInSecondsLeft(HttpSession session, long now) {
    return session != null && session.getAttribute(SessionLifetimeFilter.STARTED) instanceof Long started
        ? Math.max(0, (started + WINDOW_MINUTES * 60_000L - now) / 1000) : 0;
  }

  /** The 403 body: which proof the person must give, so the app asks for a typed check or for a new sign-in. */
  static String refusal(boolean canType) {
    return canType ? "{\"code\":\"step-up-required\",\"method\":\"typed\"}" : "{\"code\":\"step-up-required\",\"method\":\"sign-in\"}";
  }

  /** True when a sensitive action may run: a password check in the window, or (for people with no password) a fresh sign-in. */
  public static boolean satisfied(HttpSession session, long now, boolean usesPassword) {
    return secondsLeft(session, now) > 0 || (!usesPassword && freshSignInSecondsLeft(session, now) > 0);
  }

  static boolean sensitive(String method, String path) {
    return SENSITIVE.stream().anyMatch(rule -> rule.method().equals(method) && rule.path().matcher(path).matches());
  }

  public static void grant(HttpSession session, long now) {
    session.setAttribute(UNTIL, now + WINDOW_MINUTES * 60_000L);
  }

  public static long secondsLeft(HttpSession session, long now) {
    return session != null && session.getAttribute(UNTIL) instanceof Long until ? Math.max(0, (until - now) / 1000) : 0;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (enabled && authentication != null && authentication.getPrincipal() instanceof KbPrincipal principal
        && "ADMIN".equals(principal.role()) && sensitive(request.getMethod(), request.getRequestURI())
        && required.getAsBoolean()) {
      boolean canType = usesPassword.test(principal.id());
      if (!satisfied(request.getSession(false), clock.getAsLong(), canType)) {
        response.setStatus(HttpStatus.FORBIDDEN.value());
        response.setContentType("application/json");
        response.getWriter().write(refusal(canType));
        return;
      }
    }
    chain.doFilter(request, response);
  }
}
