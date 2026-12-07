package com.knowledgebridge.ops;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN only (SecurityConfig covers /api/admin/**): the signed audit export and the public key auditors check it with. */
@RestController
@RequestMapping("/api/admin/audit")
public class AuditExportController {
  private final AuditExport export;
  private final AccessService access;
  private final AuditService audit;

  public AuditExportController(AuditExport export, AccessService access, AuditService audit) {
    this.export = export;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping("/signing-key")
  AuditExport.SigningKey signingKey() {
    admin();
    return export.signingKey();
  }

  /** {@code from} and {@code to} are ISO instants (2026-12-01T00:00:00Z); the file downloads as JSON Lines. */
  @GetMapping("/export")
  ResponseEntity<byte[]> export(@RequestParam String from, @RequestParam String to) {
    KbPrincipal actor = admin();
    Instant start;
    Instant end;
    try {
      start = Instant.parse(from);
      end = Instant.parse(to);
    } catch (DateTimeParseException e) {
      throw new Rejected("audit-range");
    }
    // The export is audited before it is built, so it lists its own request when the range includes now.
    audit.record(actor.id(), "audit.export", null, from + " to " + to);
    byte[] body = export.export(start, end).getBytes(StandardCharsets.UTF_8);
    String name = "audit-" + start.toEpochMilli() + "-" + end.toEpochMilli() + ".jsonl";
    return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/x-ndjson"))
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "\"").body(body);
  }
}
