package com.knowledgebridge.appearance;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.appearance.AppearanceService.InvalidLook;
import com.knowledgebridge.appearance.AppearanceService.Kind;
import com.knowledgebridge.appearance.AppearanceService.Look;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Administrators rename AI models and plugins and pick or upload their icons. */
@RestController
public class AppearanceController {
  /** The name and icon as sent; blank means "use the default". */
  public record Input(String name, String icon) {}

  private final AppearanceService appearance;
  private final AccessService access;
  private final AuditService audit;

  /** Plain wiring. */
  public AppearanceController(AppearanceService appearance, AccessService access, AuditService audit) {
    this.appearance = appearance;
    this.access = access;
    this.audit = audit;
  }

  /** {@code kind} is "model" or "plugin"; {@code ref} is the model id or the plugin's provider key. Audited. */
  @PutMapping("/api/admin/appearance/{kind}/{ref}")
  Look set(@PathVariable String kind, @PathVariable String ref, @RequestBody Input input) {
    KbPrincipal admin = CurrentUser.require();
    access.requireAdmin(admin);
    Kind which = switch (kind.toLowerCase(Locale.ROOT)) {
      case "model" -> Kind.MODEL;
      case "plugin" -> Kind.PLUGIN;
      default -> throw new InvalidLook("invalid-kind");
    };
    Look saved = appearance.set(which, ref, input.name(), input.icon());
    audit.record(admin.id(), "appearance." + kind, ref, null);
    return saved;
  }

  @ExceptionHandler(InvalidLook.class)
  ResponseEntity<Map<String, String>> invalid(InvalidLook e) {
    return ResponseEntity.badRequest().body(Map.of("code", e.code()));
  }
}
