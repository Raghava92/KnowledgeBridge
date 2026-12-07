package com.knowledgebridge.integrations;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.integrations.PluginProfiles.Input;
import com.knowledgebridge.integrations.PluginProfiles.Profile;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Plugins with an API and an MCP connection. Everyone may list the custom plugins switched on for them; only
 * administrators add, configure, switch, or remove plugins, or read their connection settings.
 */
@RestController
public class PluginController {
  /** The switch as sent. */
  public record Enabled(boolean enabled) {}

  /** The active connection as sent: "api" or "mcp". */
  public record Active(String active) {}

  private final PluginProfiles profiles;
  private final AccessService access;

  /** Plain wiring. */
  public PluginController(PluginProfiles profiles, AccessService access) {
    this.profiles = profiles;
    this.access = access;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping("/api/plugins/custom")
  List<Profile> custom() {
    return profiles.listCustom(CurrentUser.require());
  }

  /** A personal account token as sent; it is never returned or logged. */
  public record AccountToken(String token) {
    @Override
    public String toString() {
      return "AccountToken[hidden]";
    }
  }

  /** Links the signed-in person's own account to a plugin that runs through MCP (anyone the plugin is switched on for). */
  @PutMapping("/api/plugins/{key}/account")
  Profile linkAccount(@PathVariable String key, @RequestBody AccountToken body) {
    return profiles.linkAccount(CurrentUser.require(), key, body == null ? null : body.token());
  }

  /** Removes the signed-in person's own account from a plugin. */
  @DeleteMapping("/api/plugins/{key}/account")
  ResponseEntity<Void> unlinkAccount(@PathVariable String key) {
    profiles.unlinkAccount(CurrentUser.require(), key);
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/api/admin/plugins/{key}")
  Profile get(@PathVariable String key) {
    admin();
    return profiles.get(key);
  }

  @PostMapping("/api/admin/plugins")
  Profile create(@RequestBody Input input) {
    return profiles.create(admin(), input);
  }

  @PutMapping("/api/admin/plugins/{key}")
  Profile update(@PathVariable String key, @RequestBody Input input) {
    return profiles.update(admin(), key, input);
  }

  @PutMapping("/api/admin/plugins/{key}/enabled")
  Profile enabled(@PathVariable String key, @RequestBody Enabled body) {
    return profiles.setEnabled(admin(), key, body.enabled());
  }

  @PutMapping("/api/admin/plugins/{key}/active")
  Profile active(@PathVariable String key, @RequestBody Active body) {
    return profiles.setActive(admin(), key, body.active());
  }

  /** Deletes a plugin for good (see {@link PluginProfiles#delete}). */
  @DeleteMapping("/api/admin/plugins/{key}")
  ResponseEntity<Void> remove(@PathVariable String key) {
    profiles.delete(admin(), key);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/api/admin/plugins/{key}/trash")
  ResponseEntity<Void> trash(@PathVariable String key) {
    profiles.trash(admin(), key);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/api/admin/plugins/{key}/restore")
  Profile restore(@PathVariable String key) {
    return profiles.restore(admin(), key);
  }

  @GetMapping("/api/admin/plugins/trash")
  List<PluginProfiles.Trashed> trashed() {
    admin();
    return profiles.trashed();
  }

  @GetMapping("/api/admin/plugins/removed")
  List<String> removed() {
    admin();
    return profiles.removedBuiltIns();
  }

  @PostMapping("/api/admin/plugins/{key}/add-back")
  Profile addBack(@PathVariable String key) {
    return profiles.addBack(admin(), key);
  }
}
