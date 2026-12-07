package com.knowledgebridge.bridge;

import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** The signed-in person's chat accounts and notification mirroring (Plugins > Chat apps). */
@RestController
public class BridgeController {
  /** Body of a link: the code the chat app showed. */
  public record LinkInput(String code) {}

  /** Body of the mirroring settings; {@code teamsWorkflowUrl} null keeps the stored one, "" removes it. */
  public record SettingsInput(Boolean mirrorSlack, String teamsWorkflowUrl) {}

  /** Everything the Chat apps panel shows; the booleans say which bridges the administrator switched on. */
  public record View(List<BridgeLinks.Link> links, BridgeLinks.Settings settings, boolean slackEnabled, boolean teamsEnabled,
      boolean slackMirror) {}

  private final BridgeLinks links;
  private final boolean slack;
  private final boolean teams;
  private final boolean slackMirror;

  /** A bridge is on when its secret is configured. */
  public BridgeController(BridgeLinks links, @Value("${KB_SLACK_SIGNING_SECRET:}") String slackSecret,
      @Value("${KB_TEAMS_WEBHOOK_SECRET:}") String teamsSecret, @Value("${KB_SLACK_BOT_TOKEN:}") String slackToken) {
    this.links = links;
    this.slack = !slackSecret.isBlank();
    this.teams = !teamsSecret.isBlank();
    this.slackMirror = !slackToken.isBlank();
  }

  private View view(long userId) {
    return new View(links.links(userId), links.settings(userId), slack, teams, slackMirror);
  }

  @GetMapping("/api/me/bridge")
  View get() {
    return view(CurrentUser.require().id());
  }

  @PostMapping("/api/me/bridge/link")
  View link(@RequestBody LinkInput input) {
    KbPrincipal user = CurrentUser.require();
    links.redeem(user, input.code());
    return view(user.id());
  }

  @DeleteMapping("/api/me/bridge/link/{provider}")
  ResponseEntity<View> unlink(@PathVariable String provider) {
    KbPrincipal user = CurrentUser.require();
    if (!BridgeLinks.PROVIDERS.contains(provider)) return ResponseEntity.notFound().build();
    links.unlink(user.id(), provider);
    return ResponseEntity.ok(view(user.id()));
  }

  @PutMapping("/api/me/bridge/settings")
  View settings(@RequestBody SettingsInput input) {
    KbPrincipal user = CurrentUser.require();
    links.save(user, input.mirrorSlack() == null || input.mirrorSlack(), input.teamsWorkflowUrl());
    return view(user.id());
  }
}
