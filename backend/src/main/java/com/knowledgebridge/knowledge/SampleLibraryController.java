package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN only (SecurityConfig covers /api/admin/**): the starter documents for an empty library. */
@RestController
@RequestMapping("/api/admin/samples")
public class SampleLibraryController {
  private final SampleLibrary samples;
  private final AccessService access;
  private final AuditService audit;

  public SampleLibraryController(SampleLibrary samples, AccessService access, AuditService audit) {
    this.samples = samples;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping
  SampleLibrary.Offer offer() {
    admin();
    return samples.offer();
  }

  /** Uploads the samples; they are indexed in the background like any upload. */
  @PostMapping
  ResponseEntity<Map<String, Object>> load() {
    KbPrincipal actor = admin();
    List<UUID> ids = samples.load(actor.id());
    audit.record(actor.id(), "samples.load", null, ids.size() + " document(s)");
    return ResponseEntity.status(HttpStatus.ACCEPTED).body(Map.of("loaded", ids.size()));
  }
}
