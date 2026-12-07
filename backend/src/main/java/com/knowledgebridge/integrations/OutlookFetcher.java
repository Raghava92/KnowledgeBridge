package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Outlook mail through Microsoft Graph. Each source is a mail folder: a well-known name (inbox, sentitems, archive) or a
 * folder id. Messages received in the last N days (KB_SYNC_HISTORY_DAYS, default 30) become one item each; the changeKey
 * is the version, so only changed messages are read again. Calls follow Graph v1.0 (read 2026-11-15):
 * GET /me/mailFolders/{id}/messages with $select, $filter and @odata.nextLink; the body is read as text with
 * {@code Prefer: outlook.body-content-type="text"}. Delegated permission Mail.Read (Mail.ReadBasic has no body).
 */
@Component
public class OutlookFetcher implements SourceFetcher {
  static final int MAX_MESSAGES = 500;
  static final int MAX_PAGES = 20;

  private final ObjectMapper mapper;
  private final String graph;
  private final int days;

  /** {@code graph} is overridable for tests. */
  public OutlookFetcher(ObjectMapper mapper, @Value("${kb.microsoft.graph-base:https://graph.microsoft.com/v1.0}") String graph,
      @Value("${KB_SYNC_HISTORY_DAYS:30}") int days) {
    this.mapper = mapper;
    this.graph = graph.strip().replaceAll("/+$", "");
    this.days = Math.max(1, Math.min(days, 365));
  }

  @Override
  public String provider() {
    return "outlook";
  }

  @Override
  public boolean validSource(String source) {
    return source.strip().matches("[A-Za-z0-9=_-]{3,200}");
  }

  @Override
  public String normalize(String source) {
    return source.strip();
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    JsonNode me = ApiHttp.getJson(mapper, graph + "/me", ApiHttp.bearer(token));
    String mail = me.path("mail").asText("");
    return mail.isEmpty() ? me.path("userPrincipalName").asText(null) : mail;
  }

  @Override
  public List<Item> list(String token, String folder) {
    String since = Instant.now().minusSeconds(days * 86_400L).toString();
    String url = graph + "/me/mailFolders/" + ApiHttp.enc(folder) + "/messages?$top=50"
        + "&$select=" + ApiHttp.enc("id,subject,from,receivedDateTime,changeKey")
        + "&$filter=" + ApiHttp.enc("receivedDateTime ge " + since) + "&$orderby=" + ApiHttp.enc("receivedDateTime desc");
    List<Item> items = new ArrayList<>();
    for (int page = 0; page < MAX_PAGES && url != null && items.size() < MAX_MESSAGES; page++) {
      JsonNode json = ApiHttp.getJson(mapper, url, ApiHttp.bearer(token));
      for (JsonNode message : json.path("value")) {
        if (items.size() >= MAX_MESSAGES) break;
        String id = message.path("id").asText("");
        if (id.isEmpty() || id.length() > 300) continue;
        String subject = message.path("subject").asText("");
        JsonNode address = message.path("from").path("emailAddress");
        String from = (address.path("name").asText("") + " <" + address.path("address").asText("") + ">").strip();
        String received = message.path("receivedDateTime").asText("");
        String version = message.path("changeKey").asText(received);
        items.add(new Item(id, subject.isBlank() ? "(no subject)" : subject, "Outlook " + folder + " · " + from, version, () -> {
          Map<String, String> headers = new java.util.HashMap<>(ApiHttp.bearer(token));
          headers.put("Prefer", "outlook.body-content-type=\"text\"");
          JsonNode full = ApiHttp.getJson(mapper, graph + "/me/messages/" + ApiHttp.enc(id) + "?$select=body", headers);
          return "**From:** " + from + "  \n**Received:** " + received + "  \n**Subject:** " + subject + "\n\n"
              + full.path("body").path("content").asText("").strip();
        }));
      }
      String next = json.path("@odata.nextLink").asText("");
      url = next.isEmpty() || !next.startsWith(graph + "/") ? null : next;
    }
    return items;
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(graph));
  }
}
