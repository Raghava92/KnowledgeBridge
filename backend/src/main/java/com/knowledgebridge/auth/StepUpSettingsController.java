package com.knowledgebridge.auth;

import com.knowledgebridge.access.AccessService;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Settings › Security: whether administrators confirm sensitive actions with their password (administrators only). */
@RestController
public class StepUpSettingsController {
  /** The switch as sent by the client. */
  public record Input(boolean required) {}

  private final StepUpSettings settings;
  private final AccessService access;
  private final AuditService audit;

  /** Plain wiring. */
  public StepUpSettingsController(StepUpSettings settings, AccessService access, AuditService audit) {
    this.settings = settings;
    this.access = access;
    this.audit = audit;
  }

  @GetMapping("/api/admin/security/step-up")
  Map<String, Boolean> get() {
    access.requireAdmin(CurrentUser.require());
    return Map.of("required", settings.required());
  }

  /** Changing it is itself guarded by the password re-check (StepUpFilter), so it cannot be switched off unconfirmed. */
  @PutMapping("/api/admin/security/step-up")
  Map<String, Boolean> set(@RequestBody Input input) {
    KbPrincipal admin = CurrentUser.require();
    access.requireAdmin(admin);
    settings.set(input.required());
    audit.record(admin.id(), "security.step-up", input.required() ? "on" : "off", null);
    return Map.of("required", settings.required());
  }
}
