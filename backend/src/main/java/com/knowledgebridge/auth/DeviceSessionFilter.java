package com.knowledgebridge.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.UUID;
import java.util.function.LongSupplier;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Gives every signed-in session a row in the device list and ends the session when that row was revoked. A session that
 * has no row yet (any sign-in path) gets one on its first request, so no path can skip the list.
 */
public class DeviceSessionFilter extends OncePerRequestFilter {
  static final String DEVICE = "kb.session.device";
  static final String TOUCHED = "kb.session.device.touched";
  private static final long TOUCH_EVERY_MS = 60_000;

  private final DeviceSessions devices;
  private final LongSupplier clock;

  public DeviceSessionFilter(DeviceSessions devices, LongSupplier clock) {
    this.devices = devices;
    this.clock = clock;
  }

  /** The id of this request's session in the device list, if it has one. */
  public static UUID current(HttpSession session) {
    return session != null && session.getAttribute(DEVICE) instanceof UUID id ? id : null;
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    HttpSession session = request.getSession(false);
    if (session != null && authentication != null && authentication.getPrincipal() instanceof KbPrincipal principal) {
      long now = clock.getAsLong();
      UUID id = current(session);
      if (id == null) {
        session.setAttribute(DEVICE, devices.register(principal.id(), request.getHeader("User-Agent"), request.getRemoteAddr()));
        session.setAttribute(TOUCHED, now);
      } else if (!devices.isActive(id, principal.id())) {
        session.invalidate();
        SecurityContextHolder.clearContext();
        response.setStatus(HttpStatus.UNAUTHORIZED.value());
        response.setContentType("application/json");
        response.getWriter().write("{\"code\":\"session-revoked\"}");
        return;
      } else if (!"true".equals(request.getHeader("X-KB-Background"))
          && now - (session.getAttribute(TOUCHED) instanceof Long t ? t : 0L) > TOUCH_EVERY_MS) {
        devices.touch(id);
        session.setAttribute(TOUCHED, now);
      }
    }
    chain.doFilter(request, response);
  }
}
