package com.knowledgebridge.query;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Administrators see how much work the cache saved, change its lifetime or switch it off, and clear it. */
@RestController
@RequestMapping("/api/admin/cache")
public class CacheAdminController {
  public record Change(Boolean enabled, Integer ttlHours) {}

  public record Cleared(int removed) {}

  private final ResponseCache cache;
  private final AccessService access;
  private final AuditService audit;

  public CacheAdminController(ResponseCache cache, AccessService access, AuditService audit) {
    this.cache = cache;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping
  ResponseCache.Stats stats() {
    admin();
    return cache.stats();
  }

  @PutMapping
  ResponseCache.Stats change(@RequestBody Change change) {
    KbPrincipal actor = admin();
    ResponseCache.Settings current = cache.settings();
    int ttl = change.ttlHours() == null ? current.ttlHours() : change.ttlHours();
    if (ttl < 0 || ttl > 720) throw new Rejected("cache-lifetime");
    cache.save(new ResponseCache.Settings(change.enabled() == null ? current.enabled() : change.enabled(), ttl));
    audit.record(actor.id(), "cache.settings", null, (cache.settings().enabled() ? "on" : "off") + ", " + ttl + " h");
    return cache.stats();
  }

  @DeleteMapping
  Cleared clear() {
    KbPrincipal actor = admin();
    int removed = cache.clear();
    audit.record(actor.id(), "cache.clear", null, removed + " entries");
    return new Cleared(removed);
  }

  /** The saved answers, newest first; {@code query} narrows them by question or answer text. */
  @GetMapping("/entries")
  ResponseCache.EntryPage entries(@RequestParam(required = false, defaultValue = "") String query, @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "10") int size) {
    admin();
    return cache.entries(query, page, size);
  }

  @DeleteMapping("/entries/{key}")
  ResponseEntity<Void> removeEntry(@PathVariable String key) {
    KbPrincipal actor = admin();
    if (!cache.remove(key)) return ResponseEntity.notFound().build();
    audit.record(actor.id(), "cache.remove", key.substring(0, Math.min(12, key.length())), "1 entry");
    return ResponseEntity.noContent().build();
  }

  /** Removes every saved answer that cites one knowledge item, for example after that item was corrected. */
  @DeleteMapping("/entries")
  Cleared removeBySource(@RequestParam String source) {
    KbPrincipal actor = admin();
    int removed = cache.removeBySource(source);
    audit.record(actor.id(), "cache.remove-source", source, removed + " entries");
    return new Cleared(removed);
  }
}
