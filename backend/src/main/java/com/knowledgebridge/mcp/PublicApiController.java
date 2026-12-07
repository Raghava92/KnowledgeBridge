package com.knowledgebridge.mcp;

import tools.jackson.databind.JsonNode;
import com.knowledgebridge.auth.KbPrincipal;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The public REST API, version 1, for scripts and the KnowledgeBridge SDKs. Clients authenticate with a personal access
 * token ({@code Authorization: Bearer kbp_...}, created in Plugins › Developers) and act as its owner. Off unless
 * {@code kb.api.enabled=true}. Errors are JSON {@code {"error": code}}: 401 without a valid token, 400 for bad input, 404 for
 * an item the caller cannot read, 429 with Retry-After past the rate limit. The contract is docs/api/openapi.yaml.
 */
@RestController
public class PublicApiController {
  private final ApiTokens tokens;
  private final KnowledgeApi api;
  private final boolean enabled;

  /** Plain wiring. */
  public PublicApiController(ApiTokens tokens, KnowledgeApi api, @Value("${kb.api.enabled:false}") boolean enabled) {
    this.tokens = tokens;
    this.api = api;
    this.enabled = enabled;
  }

  @GetMapping("/api/v1/search")
  ResponseEntity<Object> search(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestParam String q, @RequestParam(defaultValue = "5") int limit) {
    return run(authorization, user -> Map.of("results", api.search(user, q, limit)));
  }

  @GetMapping("/api/v1/items/{id}")
  ResponseEntity<Object> item(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @PathVariable String id) {
    return run(authorization, user -> {
      UUID parsed;
      try {
        parsed = UUID.fromString(id);
      } catch (IllegalArgumentException e) {
        throw new IllegalArgumentException("id");
      }
      return api.item(user, parsed).<Object>map(found -> found).orElse(null);
    });
  }

  @PostMapping("/api/v1/ask")
  ResponseEntity<Object> ask(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestBody JsonNode body) {
    return run(authorization, user -> api.ask(user, body.path("question").asText("")));
  }

  @GetMapping("/api/v1/folders")
  ResponseEntity<Object> folders(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
    return run(authorization, user -> Map.of("folders", api.folders(user)));
  }

  /** The token's owner, so a client can check a token before using it. */
  @GetMapping("/api/v1/me")
  ResponseEntity<Object> me(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
    return run(authorization, user -> Map.of("id", user.id(), "name", user.name(), "email", user.email(),
        "role", user.role().toLowerCase(Locale.ROOT)));
  }

  /** The API contract (docs/api/openapi.yaml, packaged with the server); public, like any API reference. */
  @GetMapping(value = "/api/v1/openapi.yaml", produces = "application/yaml")
  ResponseEntity<byte[]> contract() throws IOException {
    if (!enabled) return ResponseEntity.notFound().build();
    ClassPathResource spec = new ClassPathResource("api/openapi.yaml");
    if (!spec.exists()) return ResponseEntity.notFound().build();
    try (InputStream in = spec.getInputStream()) {
      return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"knowledgebridge-openapi.yaml\"")
          .body(in.readAllBytes());
    }
  }

  /** Authenticates, applies the rate limit, runs {@code work}; a null result is a 404. */
  private ResponseEntity<Object> run(String authorization, Function<KbPrincipal, Object> work) {
    if (!enabled) return ResponseEntity.notFound().build();
    String bearer = authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7).strip() : null;
    Optional<KbPrincipal> caller = tokens.authenticate(bearer);
    if (caller.isEmpty()) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED).header(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\"knowledgebridge\"")
          .body(Map.of("error", "unauthorized"));
    }
    try {
      api.admit(caller.get());
      Object result = work.apply(caller.get());
      return result == null ? ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "not-found")) : ResponseEntity.ok(result);
    } catch (KnowledgeApi.RateLimited e) {
      return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).header(HttpHeaders.RETRY_AFTER, Long.toString(e.retryAfterSeconds))
          .body(Map.of("error", "rate-limited"));
    } catch (IllegalArgumentException e) {
      return ResponseEntity.badRequest().body(Map.of("error", "invalid-" + e.getMessage()));
    }
  }
}
