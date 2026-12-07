package com.knowledgebridge.access;

import com.knowledgebridge.access.AccessAdminService.Input;
import com.knowledgebridge.access.AccessAdminService.UserView;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN-only (also enforced for /api/admin/** in SecurityConfig). Groups live in {@link GroupAdminController}. */
@RestController
@RequestMapping("/api/admin")
public class AccessAdminController {
  public record PasswordInput(String password) {
    @Override
    public String toString() {
      return "PasswordInput[]";
    }
  }

  private final AccessAdminService service;
  private final AccessService access;
  private final AuditService audit;
  private final AccessDomains domains;

  public AccessAdminController(AccessAdminService service, AccessService access, AuditService audit, AccessDomains domains) {
    this.domains = domains;
    this.service = service;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  private static long id(String raw) {
    try {
      return Long.parseLong(raw);
    } catch (NumberFormatException e) {
      throw new NotFoundException();
    }
  }

  @GetMapping("/users")
  List<UserView> users() {
    admin();
    return service.users();
  }

  @PostMapping("/users")
  ResponseEntity<UserView> create(@RequestBody Input input) {
    return ResponseEntity.status(HttpStatus.CREATED).body(service.create(admin(), input));
  }

  @PutMapping("/users/{id}")
  UserView update(@PathVariable String id, @RequestBody Input input) {
    return service.update(admin(), id(id), input);
  }

  @PostMapping("/users/{id}/password")
  ResponseEntity<Void> resetPassword(@PathVariable String id, @RequestBody PasswordInput input) {
    service.resetPassword(admin(), id(id), input.password());
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/users/{id}/unlock")
  UserView unlock(@PathVariable String id) {
    return service.unlock(admin(), id(id));
  }

  @PostMapping("/users/{id}/reset-security")
  UserView resetSecurity(@PathVariable String id) {
    return service.resetSecurity(admin(), id(id));
  }

  @PostMapping("/users/{id}/sign-out")
  UserView signOut(@PathVariable String id) {
    return service.signOutEverywhere(admin(), id(id));
  }

  public record Freeze(boolean frozen) {}

  /** Freezes (or unfreezes) an account: no sign-in method works while it is frozen. */
  @PostMapping("/users/{id}/freeze")
  AccessAdminService.UserView freeze(@PathVariable String id, @RequestBody Freeze input) {
    return service.freeze(admin(), id(id), input.frozen());
  }

  public record Domains(java.util.List<AccessDomains.Rule> rules) {}

  /** The e-mail domains whose people get an account on their first e-mail-code sign-in. */
  @GetMapping("/access-domains")
  Domains domains() {
    admin();
    return new Domains(domains.rules());
  }

  @PutMapping("/access-domains")
  Domains saveDomains(@RequestBody Domains input) {
    return new Domains(domains.save(admin(), input.rules()));
  }

  /** Whether anyone may create a USER account with an e-mail code. */
  public record SignUp(boolean open) {}

  @GetMapping("/access-sign-up")
  SignUp signUp() {
    admin();
    return new SignUp(domains.openSignUp());
  }

  @PutMapping("/access-sign-up")
  SignUp saveSignUp(@RequestBody SignUp input) {
    return new SignUp(domains.setOpenSignUp(admin(), input.open()));
  }

  @PostMapping("/users/{id}/trash")
  ResponseEntity<Void> trash(@PathVariable String id) {
    service.trash(admin(), id(id));
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/users/{id}/restore")
  UserView restore(@PathVariable String id) {
    return service.restore(admin(), id(id));
  }

  /** Permanent deletion; the SPA offers it from Trash, with the e-mail typed back. */
  @DeleteMapping("/users/{id}")
  ResponseEntity<Void> delete(@PathVariable String id, @RequestParam(defaultValue = "") String confirm) {
    service.delete(admin(), id(id), confirm);
    return ResponseEntity.noContent().build();
  }

  /** Clears the activity log. The typed word CLEAR is required, and the clearing itself becomes the first new entry. */
  @DeleteMapping("/audit")
  ResponseEntity<Void> clearAudit(@RequestParam(defaultValue = "") String confirm) {
    KbPrincipal actor = admin();
    if (!"CLEAR".equals(confirm)) throw new Rejected("confirmation");
    int removed = audit.clear();
    audit.record(actor.id(), "audit.clear", null, removed + " entries removed");
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/audit")
  List<Map<String, Object>> audit(@RequestParam(defaultValue = "100") int limit) {
    admin();
    return audit.recent(limit);
  }
}
