package com.knowledgebridge.auth;

import com.knowledgebridge.knowledge.PersonalData;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Personal data requests for administrators (the /api/admin path rule covers admin-only access; StepUpFilter asks for the
 * password again before an export or an erase).
 */
@RestController
@RequestMapping("/api/admin")
public class PrivacyController {
  record EraseRequest(@NotBlank @Size(max = 254) String confirm) {}

  private final PersonalData personalData;
  private final AuditService audit;

  public PrivacyController(PersonalData personalData, AuditService audit) {
    this.personalData = personalData;
    this.audit = audit;
  }

  @GetMapping("/personal-data/{id}")
  Map<String, Object> export(@PathVariable long id) {
    KbPrincipal actor = CurrentUser.require();
    Map<String, Object> data = personalData.export(id);
    audit.record(actor.id(), "personal-data.export", personalData.email(id), null);
    return data;
  }

  /** The confirmation is the person's e-mail address, typed as it is shown, so a wrong id cannot erase someone by accident. */
  @PostMapping("/personal-data/{id}/erase")
  ResponseEntity<?> erase(@PathVariable long id, @Valid @RequestBody EraseRequest body) {
    KbPrincipal actor = CurrentUser.require();
    if (!personalData.email(id).equalsIgnoreCase(body.confirm().trim())) {
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation", "reason", "confirmation-mismatch"));
    }
    return ResponseEntity.ok(Map.of("deleted", personalData.erase(actor.id(), id)));
  }
}
