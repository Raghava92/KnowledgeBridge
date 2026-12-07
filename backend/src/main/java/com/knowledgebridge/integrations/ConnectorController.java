package com.knowledgebridge.integrations;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * The connector framework's admin API: one description per connector (how it authenticates, which scopes, which source
 * forms, what it syncs, how permissions map, its limits), a health test per connector, and the REST/JSON connector list.
 */
@RestController
public class ConnectorController {
  /** What a connector is and how it behaves; the admin page renders this instead of hard-coded text. */
  public record Descriptor(String provider, String name, String auth, List<String> scopes, List<String> sourceForms,
      List<String> content, String sync, String permissions, String limits, String docs) {}

  /** Body of a REST connector save; {@code secret} null keeps the stored key, "" removes it. */
  public record RestInput(String listUrl, String itemsPointer, String idField, String titleField, String textField,
      String versionField, String nextPointer, String authHeader, String secret) {}

  static final String SYNC = "Full listing each run; items whose version is unchanged are skipped, removed items are deleted";
  static final String PERMISSIONS = "Every item of the connector goes to the one access group chosen on the plugin page";

  static final List<Descriptor> CATALOG = List.of(
      new Descriptor("github", "GitHub", "oauth2", List.of("read:user", "public_repo"), List.of("owner/repo"),
          List.of("README and Markdown files", "issues"), SYNC, PERMISSIONS, "GitHub REST rate limit; stops on 403/429",
          "https://docs.github.com/en/rest"),
      new Descriptor("slack", "Slack", "oauth2", List.of("channels:read", "channels:history"), List.of("#channel"),
          List.of("one item per channel per day"), SYNC, PERMISSIONS, "Slack tier limits; stops on 429",
          "https://api.slack.com/methods"),
      new Descriptor("confluence", "Confluence", "oauth2", List.of("read:confluence-content.all", "search:confluence", "offline_access"),
          List.of("SPACEKEY"), List.of("pages"), SYNC, PERMISSIONS, "Atlassian rate limits; stops on 429",
          "https://developer.atlassian.com/cloud/confluence/rest/v2/"),
      new Descriptor("jira", "Jira", "oauth2", List.of("read:jira-work", "read:jira-user", "offline_access"), List.of("PROJECTKEY"),
          List.of("issues: summary, description, status and comments"), SYNC, PERMISSIONS,
          "500 issues per project; Atlassian rate limits; stops on 429",
          "https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/"),
      new Descriptor("drive", "Google Drive", "oauth2", List.of("https://www.googleapis.com/auth/drive.readonly"),
          List.of("folder id", "root"), List.of("Docs, Sheets, Slides, PDF, DOCX, text", "audio and video (transcribed locally)",
              "WebVTT and SRT transcripts", "Google Meet recordings (Meet Recordings folder)"), SYNC, PERMISSIONS,
          "300 files per folder, 3 levels; recordings up to 2 GB", "https://developers.google.com/workspace/drive/api/reference/rest/v3"),
      new Descriptor("teams", "Microsoft Teams", "oauth2", List.of("ChannelMessage.Read.All", "Team.ReadBasic.All",
          "Channel.ReadBasic.All", "Files.Read", "OnlineMeetings.Read", "OnlineMeetingTranscript.Read.All", "Calendars.Read"),
          List.of("Team/Channel", "meetings", "recordings", "meeting:<join URL>"), List.of("channel messages (one item per day)",
              "meeting recordings from OneDrive (transcribed locally)", "meeting transcripts (VTT, with speakers)", "ended meetings with the Teams Copilot summary (licensed organisers)"),
          SYNC, PERMISSIONS, "Graph throttling; stops on 429; recordings up to 2 GB",
          "https://learn.microsoft.com/en-us/graph/api/resources/onlinemeeting"),
      new Descriptor("gmail", "Gmail", "oauth2", List.of("https://www.googleapis.com/auth/gmail.readonly"),
          List.of("Gmail search, for example label:INBOX newer_than:30d"), List.of("one item per message: subject, sender, date, text"),
          SYNC, PERMISSIONS, "200 messages per source", "https://developers.google.com/workspace/gmail/api/guides/sync"),
      new Descriptor("outlook", "Outlook mail", "oauth2", List.of("Mail.Read"), List.of("inbox", "sentitems", "folder id"),
          List.of("one item per message received in the history window"), SYNC, PERMISSIONS, "500 messages per folder",
          "https://learn.microsoft.com/en-us/graph/api/message-delta?view=graph-rest-1.0"),
      new Descriptor("onedrive", "OneDrive and SharePoint", "oauth2", List.of("Files.Read.All", "Sites.Read.All"),
          List.of("root", "folder path, for example Documents/Policies", "site:<tenant>.sharepoint.com:/sites/<name>"),
          List.of("Word, PDF, text, Markdown, CSV and JSON files", "audio and video (transcribed locally)"), SYNC, PERMISSIONS,
          "300 files per source, 3 levels; documents up to 20 MB, recordings up to 2 GB",
          "https://learn.microsoft.com/en-us/graph/api/driveitem-list-children?view=graph-rest-1.0"),
      new Descriptor("rest", "REST / JSON", "api-key", List.of(), List.of("connector name"),
          List.of("any JSON list API described on this page"), SYNC, PERMISSIONS, "20 pages, 1000 items per connector; same host only",
          "https://www.rfc-editor.org/rfc/rfc6901"));

  private final IntegrationService integrations;
  private final RestConnectors rest;
  private final AccessService access;

  /** Plain wiring. */
  public ConnectorController(IntegrationService integrations, RestConnectors rest, AccessService access) {
    this.integrations = integrations;
    this.rest = rest;
    this.access = access;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping("/api/admin/connectors")
  List<Descriptor> catalog() {
    admin();
    return CATALOG;
  }

  /** Calls the provider with the administrator's own connection: ok and the account, or the stable error code. */
  @PostMapping("/api/admin/connectors/{provider}/test")
  Map<String, Object> test(@PathVariable String provider) {
    KbPrincipal user = admin();
    IntegrationService.known(provider);
    Map<String, Object> out = new LinkedHashMap<>();
    try {
      String token = integrations.token(provider, user.id()).orElse(null);
      if (token == null) {
        out.put("ok", false);
        out.put("code", "not-connected");
        return out;
      }
      out.put("ok", true);
      out.put("account", integrations.fetcher(provider).accountLabel(token, null));
    } catch (ProviderError e) {
      out.put("ok", false);
      out.put("code", e.code());
    }
    return out;
  }

  @GetMapping("/api/admin/connectors/rest")
  List<RestConnectors.Config> restList() {
    admin();
    return rest.list();
  }

  @PutMapping("/api/admin/connectors/rest/{name}")
  RestConnectors.Config restSave(@PathVariable String name, @RequestBody RestInput in) {
    return rest.save(admin(), new RestConnectors.Config(name, in.listUrl(), in.itemsPointer(), in.idField(), in.titleField(),
        in.textField(), in.versionField(), in.nextPointer(), in.authHeader(), false), in.secret());
  }

  @DeleteMapping("/api/admin/connectors/rest/{name}")
  ResponseEntity<Void> restRemove(@PathVariable String name) {
    rest.remove(admin(), name);
    return ResponseEntity.noContent().build();
  }
}
