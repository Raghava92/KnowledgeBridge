package com.knowledgebridge.auth;

import com.knowledgebridge.access.Rejected;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Single sign-on: the browser is sent to the provider and comes back to the callback, which signs the person in or, when
 * this server wants a second factor, leaves that step in the session for the sign-in page to pick up once. Settings are
 * for administrators only (the /api/admin path is restricted in {@link SecurityConfig}).
 */
@RestController
public class SingleSignOnController {
  private static final Set<String> FAILURES = Set.of("expired", "unavailable", "no-account", "unverified-email", "failed", "locked");

  private final SingleSignOn sso;
  private final SecurityService security;

  public SingleSignOnController(SingleSignOn sso, SecurityService security) {
    this.sso = sso;
    this.security = security;
  }

  @GetMapping("/api/security/sso/{provider}/start")
  ResponseEntity<Void> start(@PathVariable String provider) {
    try {
      return redirect(sso.start(provider));
    } catch (Rejected | IllegalArgumentException e) {
      return redirect("/?sso=unavailable");
    }
  }

  @GetMapping("/api/security/sso/{provider}/callback")
  ResponseEntity<Void> callback(@PathVariable String provider, @RequestParam(required = false) String code,
      @RequestParam(required = false) String state, @RequestParam(required = false) String error,
      HttpServletRequest request, HttpServletResponse response) {
    try {
      if (error != null) return redirect("/?sso=cancelled");
      KbPrincipal principal = sso.complete(provider, code, state);
      Map<String, Object> next = security.afterSingleSignOn(principal, request, response);
      if ("complete".equals(next.get("step"))) return redirect("/");
      request.getSession(true).setAttribute(SingleSignOn.RESULT, next);
      return redirect("/?sso=continue");
    } catch (Rejected e) {
      return redirect("/?sso=" + (FAILURES.contains(e.getMessage()) ? e.getMessage() : "failed"));
    } catch (SecurityService.Denied e) {
      return redirect("/?sso=locked");
    }
  }

  /** The second-factor step left by the callback; it can be read once. */
  @GetMapping("/api/security/sso/result")
  ResponseEntity<Object> result(HttpServletRequest request) {
    HttpSession session = request.getSession(false);
    Object next = session == null ? null : session.getAttribute(SingleSignOn.RESULT);
    if (next == null) return ResponseEntity.notFound().build();
    session.removeAttribute(SingleSignOn.RESULT);
    return ResponseEntity.ok(next);
  }

  @GetMapping("/api/admin/sso")
  List<SingleSignOn.ProviderView> providers() {
    CurrentUser.require();
    return sso.providers();
  }

  @PutMapping("/api/admin/sso/{provider}")
  List<SingleSignOn.ProviderView> save(@PathVariable String provider, @RequestBody SingleSignOn.ProviderUpdate update) {
    return sso.save(CurrentUser.require(), provider, update);
  }

  private static ResponseEntity<Void> redirect(String target) {
    return ResponseEntity.status(HttpStatus.FOUND).header(HttpHeaders.LOCATION, URI.create(target).toString()).build();
  }
}
