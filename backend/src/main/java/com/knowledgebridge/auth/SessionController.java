package com.knowledgebridge.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/session")
public class SessionController {
  record LoginRequest(@NotBlank @Size(max = 254) String email, @NotBlank @Size(max = 128) String password) {
    @Override
    public String toString() {
      return "LoginRequest[" + email + "]"; // the password must never reach a log line
    }
  }

  record PasswordChange(@NotBlank @Size(max = 128) String current, @NotBlank @Size(max = 128) String next) {
    @Override
    public String toString() {
      return "PasswordChange[]";
    }
  }

  private final AuthenticationManager manager;
  private final SessionStarter starter;
  private final SecurityStore security;
  private final UserRepository users;
  private final PasswordEncoder encoder;
  private final AuditService audit;
  private final LoginAttempts attempts;
  private final SecondFactorPolicy secondFactor;
  private final DeviceSessions devices;

  public SessionController(AuthenticationManager manager, SessionStarter starter, SecurityStore security,
      UserRepository users, PasswordEncoder encoder, AuditService audit, LoginAttempts attempts, SecondFactorPolicy secondFactor,
      DeviceSessions devices) {
    this.secondFactor = secondFactor;
    this.devices = devices;
    this.manager = manager;
    this.starter = starter;
    this.security = security;
    this.users = users;
    this.encoder = encoder;
    this.audit = audit;
    this.attempts = attempts;
  }

  static Map<String, String> view(KbPrincipal p) {
    return Map.of("id", Long.toString(p.id()), "name", p.name(), "role", p.role());
  }

  /** The SPA treats JSON null as signed out. */
  @GetMapping
  ResponseEntity<?> current(Authentication authentication, HttpServletRequest request) {
    if (authentication != null && authentication.getPrincipal() instanceof KbPrincipal p) {
      java.util.Map<String, String> view = new java.util.HashMap<>(view(p));
      // The app uses this to send a restricted session to the sign-in security screen.
      if (SecuritySetupFilter.recovery(request) > 0) view.put("restriction", "recovery");
      else if (secondFactor.needsEnrollment(p.id())) view.put("restriction", "setup");
      return ResponseEntity.ok(view);
    }
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body("null");
  }

  private static ResponseEntity<Map<String, Object>> locked() {
    return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("code", "locked"));
  }

  /**
   * Failures are counted per e-mail address whether or not the account exists, so the "attempts left" figure and the
   * lock look identical for real and made-up addresses. Wrong password, unknown user and disabled account are one case.
   */
  @PostMapping("/login")
  ResponseEntity<?> login(@Valid @RequestBody LoginRequest body, HttpServletRequest request,
      HttpServletResponse response) {
    String email = body.email().trim();
    if (attempts.isLocked(email)) return locked();
    Authentication authentication;
    try {
      authentication = manager.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(email, body.password()));
    } catch (AuthenticationException e) {
      int failures = attempts.recordFailure(email, users.isAdminEmail(email));
      if (failures >= LoginAttempts.MAX_FAILURES) {
        audit.record(null, "login.locked", email, failures + " failed attempts");
        return locked();
      }
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
          .body(Map.of("code", "unauthenticated", "attemptsLeft", LoginAttempts.MAX_FAILURES - failures));
    }
    KbPrincipal principal = (KbPrincipal) authentication.getPrincipal();
    // A password alone must never open a session for an account that asked for a second factor or switched
    // password sign-in off; those accounts sign in through /api/security.
    if (security.needsSecondStep(principal.id())) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("code", "unauthenticated"));
    }
    starter.start(principal, authentication, request, response);
    return ResponseEntity.ok(view(principal));
  }

  /**
   * Changes the signed-in user's own password. It needs the current password, applies the password policy, bumps the
   * session epoch (ending every session, including this one) and is audited.
   */
  @PostMapping("/password")
  ResponseEntity<?> changePassword(@Valid @RequestBody PasswordChange body, HttpServletRequest request) {
    KbPrincipal user = CurrentUser.require();
    if (!encoder.matches(body.current(), users.passwordHash(user.id()))) {
      audit.record(user.id(), "password.change.rejected", user.email(), "wrong current password");
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation", "reason", "current-password-incorrect"));
    }
    String violation = PasswordPolicy.violation(body.next(), user.email());
    if (violation != null || encoder.matches(body.next(), users.passwordHash(user.id()))) {
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation",
          "reason", violation != null ? violation : "same-as-current"));
    }
    users.setPassword(user.id(), encoder.encode(body.next()));
    attempts.clear(user.email());
    audit.record(user.id(), "password.change", user.email(), null);
    var session = request.getSession(false);
    if (session != null) session.invalidate();
    SecurityContextHolder.clearContext();
    return ResponseEntity.noContent().build();
  }

  record StepUpRequest(@NotBlank @Size(max = 128) String password) {
    @Override
    public String toString() {
      return "StepUpRequest[]";
    }
  }

  /** The signed-in browser sessions of this person, newest activity first; {@code current} marks the one asking. */
  @GetMapping("/devices")
  List<Map<String, Object>> devices(HttpServletRequest request) {
    KbPrincipal user = CurrentUser.require();
    UUID current = DeviceSessionFilter.current(request.getSession(false));
    return devices.list(user.id()).stream().map(d -> {
      Map<String, Object> row = new java.util.LinkedHashMap<>();
      row.put("id", d.id().toString());
      row.put("userAgent", d.userAgent());
      row.put("address", d.address());
      row.put("createdAt", d.createdAt().toString());
      row.put("lastSeenAt", d.lastSeenAt().toString());
      row.put("current", d.id().equals(current));
      return row;
    }).toList();
  }

  /** Ends one of this person's other sessions. Ending the current one is a sign-out, not a revoke. */
  @DeleteMapping("/devices/{id}")
  ResponseEntity<Void> revokeDevice(@PathVariable UUID id, HttpServletRequest request) {
    KbPrincipal user = CurrentUser.require();
    if (id.equals(DeviceSessionFilter.current(request.getSession(false)))) return ResponseEntity.status(HttpStatus.BAD_REQUEST).build();
    if (!devices.revoke(id, user.id())) return ResponseEntity.notFound().build();
    audit.record(user.id(), "session.revoke", user.email(), id.toString());
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/devices/revoke-others")
  Map<String, Integer> revokeOthers(HttpServletRequest request) {
    KbPrincipal user = CurrentUser.require();
    UUID current = DeviceSessionFilter.current(request.getSession(false));
    int ended = current == null ? 0 : devices.revokeOthers(user.id(), current);
    audit.record(user.id(), "session.revoke-others", user.email(), ended + " sessions");
    return Map.of("ended", ended);
  }

  /** Seconds left in the recent-password window of this session (0 when it is not open). */
  @GetMapping("/step-up")
  Map<String, Object> stepUpStatus(HttpServletRequest request) {
    KbPrincipal user = CurrentUser.require();
    var session = request.getSession(false);
    long now = System.currentTimeMillis();
    boolean canType = security.profile(user.id()).passwordEnabled();
    long left = Math.max(StepUpFilter.secondsLeft(session, now), canType ? 0 : StepUpFilter.freshSignInSecondsLeft(session, now));
    return Map.of("active", left > 0, "secondsLeft", left, "method", canType ? "typed" : "sign-in");
  }

  /** Checks the password again and opens the window. Wrong passwords count toward the same lock as sign-in. */
  @PostMapping("/step-up")
  ResponseEntity<?> stepUp(@Valid @RequestBody StepUpRequest body, HttpServletRequest request) {
    KbPrincipal user = CurrentUser.require();
    if (!security.profile(user.id()).passwordEnabled()) {
      // No password to check: a fresh sign-in is the proof, so the answer is to sign in again.
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation", "reason", "sign-in-again"));
    }
    if (attempts.isLocked(user.email())) return locked();
    if (!encoder.matches(body.password(), users.passwordHash(user.id()))) {
      int failures = attempts.recordFailure(user.email(), "ADMIN".equals(user.role()));
      audit.record(user.id(), "step-up.rejected", user.email(), "wrong password");
      if (failures >= LoginAttempts.MAX_FAILURES) return locked();
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation", "reason", "current-password-incorrect"));
    }
    var session = request.getSession(false);
    if (session == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
    StepUpFilter.grant(session, System.currentTimeMillis());
    audit.record(user.id(), "step-up", user.email(), null);
    return ResponseEntity.ok(Map.of("active", true, "secondsLeft", StepUpFilter.WINDOW_MINUTES * 60));
  }

  @PostMapping("/logout")
  ResponseEntity<Void> logout(HttpServletRequest request) {
    var session = request.getSession(false);
    if (session != null) session.invalidate();
    SecurityContextHolder.clearContext();
    return ResponseEntity.noContent().build();
  }
}
