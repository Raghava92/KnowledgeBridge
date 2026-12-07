package com.knowledgebridge.integrations;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.integrations.OAuthAppSettings.Summary;
import com.knowledgebridge.integrations.OAuthAppSettings.Update;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * The sign-in applications behind the built-in plugins, for administrators only: which are ready, where each came from, the
 * callback addresses to register with the provider, and storing or removing a registration made in the app.
 */
@RestController
public class PluginAppController {
  /**
   * One registration as an administrator sees it. {@code serverSettings} says the server's own settings already provide it;
   * {@code ready} says the plugins that use it can sign people in now. The secret is never returned.
   */
  public record AppView(String id, String name, List<String> plugins, String clientId, boolean secretSet, String directory,
      boolean serverSettings, boolean ready, List<String> redirectUris) {}

  private final OAuthAppSettings settings;
  private final OAuthApps apps;
  private final IntegrationService integrations;
  private final AccessService access;

  /** Plain wiring. */
  public PluginAppController(OAuthAppSettings settings, OAuthApps apps, IntegrationService integrations, AccessService access) {
    this.settings = settings;
    this.apps = apps;
    this.integrations = integrations;
    this.access = access;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  /** Every registration, in the order the settings list them. */
  @GetMapping("/api/admin/plugin-apps")
  public List<AppView> list() {
    admin();
    return views();
  }

  /** Stores one registration (a blank secret keeps the stored one) and returns them all. */
  @PutMapping("/api/admin/plugin-apps/{vendor}")
  public List<AppView> save(@PathVariable String vendor, @RequestBody Update update) {
    settings.save(admin(), vendor, update);
    return views();
  }

  /** Removes a registration stored in the app; the server settings, if any, apply again. */
  @DeleteMapping("/api/admin/plugin-apps/{vendor}")
  public List<AppView> remove(@PathVariable String vendor) {
    settings.clear(admin(), vendor);
    return views();
  }

  private List<AppView> views() {
    List<AppView> out = new ArrayList<>();
    for (Map.Entry<String, List<String>> vendor : OAuthAppSettings.VENDORS.entrySet()) {
      String first = vendor.getValue().get(0);
      Summary own = settings.summary(vendor.getKey()).orElse(new Summary("", false, ""));
      OAuthApps.App app = apps.app(first);
      out.add(new AppView(vendor.getKey(), OAuthAppSettings.NAMES.get(vendor.getKey()), vendor.getValue(), own.clientId(),
          own.secretSet(), own.directory(), apps.configuredByServer(first), app != null && app.configured(),
          vendor.getValue().stream().map(integrations::redirectUri).toList()));
    }
    return out;
  }
}
