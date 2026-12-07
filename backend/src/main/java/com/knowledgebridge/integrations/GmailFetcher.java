package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Gmail. Each source is a Gmail search query (for example {@code label:INBOX newer_than:30d}); each message becomes one item
 * with its subject, sender, date and body text. Calls follow the Gmail API v1 documentation (read 2026-11-15):
 * users.messages.list with q and pageToken, users.messages.get with format=metadata (listing) and format=full (text).
 * Scope gmail.readonly. A message's id never changes, so an unchanged message is never fetched twice.
 */
@Component
public class GmailFetcher implements SourceFetcher {
  static final int MAX_MESSAGES = 200;
  static final int MAX_QUERY = 200;

  private final ObjectMapper mapper;
  private final String api;

  /** {@code api} is overridable for tests. */
  public GmailFetcher(ObjectMapper mapper, @Value("${kb.gmail.api-base:https://gmail.googleapis.com}") String api) {
    this.mapper = mapper;
    this.api = api.strip().replaceAll("/+$", "");
  }

  @Override
  public String provider() {
    return "gmail";
  }

  @Override
  public boolean validSource(String source) {
    String s = source.strip();
    return !s.isEmpty() && s.length() <= MAX_QUERY && s.chars().noneMatch(Character::isISOControl);
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    return ApiHttp.getJson(mapper, api + "/gmail/v1/users/me/profile", ApiHttp.bearer(token)).path("emailAddress").asText(null);
  }

  @Override
  public List<Item> list(String token, String query) {
    List<Item> items = new ArrayList<>();
    String pageToken = "";
    String base = api + "/gmail/v1/users/me/messages";
    do {
      JsonNode page = ApiHttp.getJson(mapper, base + "?maxResults=100&q=" + ApiHttp.enc(query.strip())
          + (pageToken.isEmpty() ? "" : "&pageToken=" + ApiHttp.enc(pageToken)), ApiHttp.bearer(token));
      for (JsonNode ref : page.path("messages")) {
        if (items.size() >= MAX_MESSAGES) break;
        String id = ref.path("id").asText("");
        if (!id.matches("[A-Za-z0-9]{1,64}")) continue;
        JsonNode meta = ApiHttp.getJson(mapper, base + "/" + id + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From"
            + "&metadataHeaders=Date", ApiHttp.bearer(token));
        String subject = header(meta, "Subject");
        String from = header(meta, "From");
        String date = header(meta, "Date");
        items.add(new Item(id, subject.isBlank() ? "(no subject)" : subject, "Gmail · " + from, id, () -> {
          JsonNode full = ApiHttp.getJson(mapper, base + "/" + id + "?format=full", ApiHttp.bearer(token));
          String body = body(full.path("payload"));
          return "**From:** " + from + "  \n**Date:** " + date + "  \n**Subject:** " + subject + "\n\n" + body.strip();
        }));
      }
      pageToken = page.path("nextPageToken").asText("");
    } while (!pageToken.isEmpty() && items.size() < MAX_MESSAGES);
    return items;
  }

  static String header(JsonNode message, String name) {
    for (JsonNode header : message.path("payload").path("headers")) {
      if (name.equalsIgnoreCase(header.path("name").asText())) return header.path("value").asText("");
    }
    return "";
  }

  /** The text/plain part when there is one, else text/html reduced to text; attachments are skipped. */
  static String body(JsonNode part) {
    String plain = find(part, "text/plain");
    if (plain != null) return plain;
    String html = find(part, "text/html");
    return html == null ? "" : Text.html(html);
  }

  private static String find(JsonNode part, String mime) {
    if (mime.equals(part.path("mimeType").asText()) && part.path("filename").asText("").isEmpty()) {
      String data = part.path("body").path("data").asText("");
      if (!data.isEmpty()) {
        try {
          return new String(Base64.getUrlDecoder().decode(data), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
          return null;
        }
      }
    }
    for (JsonNode child : part.path("parts")) {
      String found = find(child, mime);
      if (found != null) return found;
    }
    return null;
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(api));
  }
}
