package com.knowledgebridge.models;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.models.ModelService.Input;
import com.knowledgebridge.models.ModelService.Managed;
import com.knowledgebridge.models.ModelService.Policy;
import com.knowledgebridge.web.NotFoundException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN-only model registry (also enforced in SecurityConfig). Responses never contain API keys. */
@RestController
@RequestMapping("/api/admin/models")
public class ModelAdminController {
  public record Enabled(boolean enabled) {}

  private final ModelService models;
  private final AccessService access;
  private final AuditService audit;
  private final PricingService pricing;
  private final LocalWeights weights;

  public record Import(String path, String name) {}

  public ModelAdminController(ModelService models, AccessService access, AuditService audit, PricingService pricing,
      LocalWeights weights) {
    this.weights = weights;
    this.models = models;
    this.access = access;
    this.audit = audit;
    this.pricing = pricing;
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
  List<Managed> list() {
    admin();
    return models.list();
  }

  @PostMapping
  ResponseEntity<Managed> create(@RequestBody Input input) {
    KbPrincipal actor = admin();
    Managed created = models.create(input);
    audit.record(actor.id(), "model.create", created.id(), created.name() + " via " + created.protocol());
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  @PutMapping("/{id}")
  Managed update(@PathVariable String id, @RequestBody Input input) {
    KbPrincipal actor = admin();
    Managed updated = models.update(id(id), input);
    audit.record(actor.id(), "model.update", id, updated.name() + (input.apiKey() != null && !input.apiKey().isBlank() ? " (key replaced)" : ""));
    return updated;
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> remove(@PathVariable String id) {
    KbPrincipal actor = admin();
    models.remove(id(id));
    audit.record(actor.id(), "model.trash", id, null);
    return ResponseEntity.noContent().build();
  }

  public record Order(List<String> ids) {}

  @PutMapping("/order")
  List<Managed> reorder(@RequestBody Order body) {
    KbPrincipal actor = admin();
    List<Managed> ordered = models.reorder(body.ids() == null ? null : body.ids().stream().map(ModelAdminController::id).toList());
    audit.record(actor.id(), "model.reorder", null, ordered.size() + " models");
    return ordered;
  }

  @GetMapping("/trash")
  List<ModelRepository.Trashed> trash() {
    admin();
    return models.trashed();
  }

  @PostMapping("/{id}/restore")
  ResponseEntity<Void> restore(@PathVariable String id) {
    KbPrincipal actor = admin();
    models.restore(id(id));
    audit.record(actor.id(), "model.restore", id, null);
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/{id}/permanent")
  ResponseEntity<Void> purge(@PathVariable String id) {
    KbPrincipal actor = admin();
    models.purge(id(id));
    audit.record(actor.id(), "model.purge", id, null);
    return ResponseEntity.noContent().build();
  }

  @PutMapping("/{id}/enabled")
  Managed enabled(@PathVariable String id, @RequestBody Enabled body) {
    KbPrincipal actor = admin();
    audit.record(actor.id(), body.enabled() ? "model.enable" : "model.disable", id, null);
    return models.setEnabled(id(id), body.enabled());
  }

  @PostMapping("/{id}/test")
  Managed test(@PathVariable String id) {
    admin();
    return models.test(id(id));
  }

  /** Compares this model's configured rates with the provider's published ones (OpenRouter only). */
  @PostMapping("/{id}/pricing-check")
  PricingService.Check pricingCheck(@PathVariable String id) {
    KbPrincipal actor = admin();
    PricingService.Check check = pricing.verify(id(id));
    audit.record(actor.id(), "model.pricing-check", id, check.status());
    return check;
  }

  /** One model's circuit-breaker state, for the AI models page. */
  public record Health(String id, String name, ModelHealth.View health) {}

  /**
   * Each model's recent failures and whether answers are skipping it for now. Kept in memory per server, so it shows this
   * server's view only; nothing here contains a key or question text.
   */
  @GetMapping("/health")
  List<Health> health() {
    admin();
    return models.list().stream()
        .map(model -> new Health(model.id(), model.name(), models.health().view(UUID.fromString(model.id())))).toList();
  }

  @GetMapping("/pricing-alerts")
  List<PricingService.Check> pricingAlerts() {
    admin();
    return pricing.alerts();
  }

  @GetMapping("/default-policy")
  Policy policy() {
    admin();
    return models.policy();
  }

  @PutMapping("/default-policy")
  Policy setPolicy(@RequestBody Policy policy) {
    KbPrincipal actor = admin();
    Policy saved = models.setPolicy(policy);
    audit.record(actor.id(), "model.default", saved.modelId(), null);
    return saved;
  }

  /** Weights found in the operator's models folder, remote runtime hosts and whether importing is possible. */
  @GetMapping("/local/options")
  LocalWeights.Options localOptions() {
    admin();
    return weights.options();
  }

  @GetMapping("/local/installed")
  List<String> installed(@org.springframework.web.bind.annotation.RequestParam(defaultValue = "pc") String runtime) {
    admin();
    return weights.installed(runtime);
  }

  @PostMapping("/local/import")
  ResponseEntity<LocalWeights.Job> importWeights(@RequestBody Import body) {
    KbPrincipal actor = admin();
    LocalWeights.Job job = weights.start(body.path(), body.name());
    audit.record(actor.id(), "model.import", job.name(), job.path());
    return ResponseEntity.status(HttpStatus.ACCEPTED).body(job);
  }

  @GetMapping("/local/import/{id}")
  LocalWeights.Job importStatus(@PathVariable String id) {
    admin();
    return weights.job(id);
  }
}
