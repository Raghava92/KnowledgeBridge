package com.knowledgebridge.productivity;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.integrations.IntegrationService;
import com.knowledgebridge.integrations.IntegrationService.View;
import com.knowledgebridge.integrations.IntegrationSync;
import java.net.URI;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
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

/**
 * Workspace plugins. Everyone signed in sees which plugins are available; configuring, connecting and syncing are
 * administrator actions (one workspace account feeds each plugin). Wire shape follows frontend/src/services/integrationService.ts.
 */
@RestController
@RequestMapping("/api/integrations")
public class IntegrationController {
  public record Draft(List<String> scopes, String syncPolicy, String groupId, java.util.Map<String, String> sourceGroups) {}

  public record Enabled(boolean enabled) {}

  private final com.knowledgebridge.integrations.PluginProfiles profiles;
  private final IntegrationService service;
  private final IntegrationSync sync;
  private final AccessService access;

  public IntegrationController(IntegrationService service, IntegrationSync sync, AccessService access,
      com.knowledgebridge.integrations.PluginProfiles profiles) {
    this.profiles = profiles;
    this.service = service;
    this.sync = sync;
    this.access = access;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping
  List<View> list() {
    return service.list(CurrentUser.require());
  }

  @PutMapping("/{provider}")
  View saveDraft(@PathVariable String provider, @RequestBody Draft draft) {
    return service.saveDraft(admin(), provider, draft.scopes(), draft.syncPolicy(), draft.groupId(), draft.sourceGroups());
  }

  @PutMapping("/{provider}/enabled")
  View setEnabled(@PathVariable String provider, @RequestBody Enabled body) {
    View view = service.setEnabled(admin(), provider, body.enabled());
    // A plugin whose MCP connection is active switches its MCP server with it.
    profiles.refresh(provider);
    return view;
  }

  @PostMapping("/{provider}/connect")
  Map<String, String> connect(@PathVariable String provider) {
    return Map.of("provider", provider, "authorizationUrl", service.startConnect(CurrentUser.require(), provider));
  }

  /** GitHub sends the browser back here; the outcome is shown on the Plugins page through the query string. */
  @GetMapping("/{provider}/callback")
  ResponseEntity<Void> callback(@PathVariable String provider, @RequestParam(required = false) String code,
      @RequestParam(required = false) String state, @RequestParam(required = false) String error) {
    KbPrincipal user = CurrentUser.require();
    String target;
    try {
      if (error != null) throw new Rejected("access-denied");
      service.completeConnect(user, provider, code, state);
      target = "/plugins?connected=" + provider;
    } catch (Rejected e) {
      target = "/plugins?error=" + e.getMessage();
    }
    return ResponseEntity.status(HttpStatus.FOUND).header(HttpHeaders.LOCATION, URI.create(target).toString()).build();
  }

  @DeleteMapping("/{provider}/connection")
  ResponseEntity<Void> disconnect(@PathVariable String provider) {
    service.disconnect(CurrentUser.require(), provider);
    return ResponseEntity.noContent().build();
  }

  /** The plugin's last sync runs, newest first, with what each could not read (administrators only). */
  @GetMapping("/{provider}/runs")
  List<IntegrationService.Run> runs(@PathVariable String provider) {
    admin();
    return service.runs(provider, 20);
  }

  /** Queues a sync and returns at once; the page polls the status. */
  @PostMapping("/{provider}/sync")
  ResponseEntity<View> sync(@PathVariable String provider) {
    KbPrincipal user = admin();
    sync.start(provider, user.id());
    return ResponseEntity.status(HttpStatus.ACCEPTED).body(service.view(provider, user));
  }
}
