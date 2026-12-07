package com.knowledgebridge.auth;

import tools.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Sign-in security API. Sign-in steps are reachable without a session (the flow id is the capability and is single use);
 * everything else checks the session inside the service. Paths are chosen here; the SPA transport maps to them.
 */
@RestController
@RequestMapping("/api/security")
public class SecurityController {
  private final SecurityService service;
  private final SingleSignOn sso;

  public SecurityController(SecurityService service, SingleSignOn sso) {
    this.service = service;
    this.sso = sso;
  }

  @GetMapping("/public")
  Map<String, Object> publicConfiguration() {
    Map<String, Object> out = new java.util.LinkedHashMap<>(service.publicConfiguration());
    out.put("sso", sso.signInOptions());
    return out;
  }

  @GetMapping("/profile")
  Map<String, Object> profile() {
    return service.profile(CurrentUser.require());
  }

  @PostMapping("/begin")
  Map<String, Object> begin(@RequestBody JsonNode body, HttpServletRequest request, HttpServletResponse response) {
    return service.begin(body, request, response);
  }

  @PostMapping("/flows/{id}/advance")
  Map<String, Object> advance(@PathVariable String id, @RequestBody JsonNode proof, HttpServletRequest request,
      HttpServletResponse response) {
    return service.advance(id, proof, request, response);
  }

  @DeleteMapping("/flows/{id}")
  ResponseEntity<Void> cancel(@PathVariable String id) {
    service.cancel(id);
    return ResponseEntity.noContent().build();
  }

  @ExceptionHandler(SecurityService.Denied.class)
  ResponseEntity<Map<String, Object>> denied(SecurityService.Denied e) {
    return ResponseEntity.status(HttpStatus.valueOf(e.status)).body(e.body);
  }
}
