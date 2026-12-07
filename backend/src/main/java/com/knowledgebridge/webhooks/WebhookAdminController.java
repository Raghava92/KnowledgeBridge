package com.knowledgebridge.webhooks;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN only (SecurityConfig covers /api/admin/**): outgoing webhooks. Every change is audited; secrets are shown once. */
@RestController
@RequestMapping("/api/admin/webhooks")
public class WebhookAdminController {
  /** A new webhook: a name, an https URL and the events it receives. */
  public record Input(String name, String url, List<String> events) {}

  private final Webhooks webhooks;
  private final AccessService access;
  private final AuditService audit;

  public WebhookAdminController(Webhooks webhooks, AccessService access, AuditService audit) {
    this.webhooks = webhooks;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  private static UUID id(String raw) {
    try {
      return UUID.fromString(raw);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
  }

  @GetMapping
  List<Webhooks.View> list() {
    admin();
    return webhooks.list();
  }

  @PostMapping
  ResponseEntity<Webhooks.Created> create(@RequestBody Input input) {
    KbPrincipal actor = admin();
    Webhooks.Created created = webhooks.create(input.name(), input.url(), input.events());
    audit.record(actor.id(), "webhook.create", created.webhook().id(), String.join(",", created.webhook().events()));
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@PathVariable String id) {
    KbPrincipal actor = admin();
    if (!webhooks.delete(id(id))) throw new NotFoundException();
    audit.record(actor.id(), "webhook.delete", id, null);
    return ResponseEntity.noContent().build();
  }

  /** Sends a signed test event now and reports what the endpoint answered. */
  @PostMapping("/{id}/test")
  Map<String, String> test(@PathVariable String id) {
    admin();
    return Map.of("status", webhooks.test(id(id)));
  }
}
