package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Slack public channels (sources are {@code #name}, {@code name} or a channel id). One item per channel per day over the
 * last N days (default 30), built from plain messages only (no joins, bot or system subtypes). Calls follow Slack's Web API
 * documentation (read 2026-10-21): conversations.list to find a channel by name, conversations.history to read it. The app
 * must be a member of the channel (invite it with /invite); otherwise Slack answers not_in_channel and the source is reported
 * as failed.
 */
@Component
public class SlackFetcher implements SourceFetcher {
  static final Pattern NAME = Pattern.compile("^#?[a-z0-9][a-z0-9._-]{0,79}$");
  static final Pattern ID = Pattern.compile("^[CG][A-Z0-9]{8,14}$");
  static final int MAX_PAGES = 10;

  private final ObjectMapper mapper;
  private final String api;
  private final int days;

  public SlackFetcher(ObjectMapper mapper, @Value("${kb.slack.api-base:https://slack.com/api}") String api,
      @Value("${KB_SYNC_HISTORY_DAYS:30}") int days) {
    this.mapper = mapper;
    this.api = api.strip().replaceAll("/+$", "");
    this.days = Math.max(1, Math.min(days, 365));
  }

  @Override
  public String provider() {
    return "slack";
  }

  @Override
  public boolean validSource(String source) {
    String value = source.strip();
    return NAME.matcher(value).matches() || ID.matcher(value).matches();
  }

  @Override
  public String normalize(String source) {
    String value = source.strip();
    return value.startsWith("#") ? value.substring(1) : value;
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    String team = tokenResponse == null ? "" : tokenResponse.path("team").path("name").asText("");
    return team.isEmpty() ? null : team;
  }

  private JsonNode call(String token, String method, String query) {
    JsonNode json = ApiHttp.getJson(mapper, api + "/" + method + "?" + query, ApiHttp.bearer(token));
    if (json.path("ok").asBoolean(false)) return json;
    switch (json.path("error").asText("")) {
      case "ratelimited" -> throw new ProviderError("rate-limited");
      case "invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive" -> throw new ProviderError("unauthorized");
      case "channel_not_found", "not_in_channel", "is_archived" -> throw new ProviderError("not-found");
      default -> throw new ProviderError("rejected");
    }
  }

  private String channelId(String token, String source) {
    if (ID.matcher(source).matches()) return source;
    String cursor = "";
    for (int page = 0; page < MAX_PAGES; page++) {
      JsonNode json = call(token, "conversations.list", "types=public_channel&exclude_archived=true&limit=200" + (cursor.isEmpty() ? "" : "&cursor=" + ApiHttp.enc(cursor)));
      for (JsonNode channel : json.path("channels")) {
        if (source.equals(channel.path("name").asText())) return channel.path("id").asText();
      }
      cursor = json.path("response_metadata").path("next_cursor").asText("");
      if (cursor.isEmpty()) break;
    }
    throw new ProviderError("not-found");
  }

  @Override
  public List<Item> list(String token, String source) {
    String channel = channelId(token, source);
    long oldest = Instant.now().minusSeconds(days * 86_400L).getEpochSecond();
    Map<String, List<String>> byDay = new TreeMap<>();
    String cursor = "";
    for (int page = 0; page < MAX_PAGES; page++) {
      JsonNode json = call(token, "conversations.history",
          "channel=" + ApiHttp.enc(channel) + "&oldest=" + oldest + "&limit=200" + (cursor.isEmpty() ? "" : "&cursor=" + ApiHttp.enc(cursor)));
      for (JsonNode message : json.path("messages")) {
        String text = message.path("text").asText("").strip();
        if (!"message".equals(message.path("type").asText()) || message.hasNonNull("subtype") || text.isEmpty()) continue;
        double ts = Double.parseDouble(message.path("ts").asText("0"));
        Instant at = Instant.ofEpochSecond((long) ts);
        byDay.computeIfAbsent(Text.day(at), k -> new ArrayList<>()).add(String.format("%020.6f", ts) + "\u0000[" + Text.time(at) + "] " + text);
      }
      cursor = json.path("response_metadata").path("next_cursor").asText("");
      if (!json.path("has_more").asBoolean(false) || cursor.isEmpty()) break;
    }
    List<Item> items = new ArrayList<>();
    for (Map.Entry<String, List<String>> day : byDay.entrySet()) {
      List<String> lines = day.getValue().stream().sorted().map(line -> line.substring(line.indexOf('\u0000') + 1)).toList();
      String transcript = String.join("\n", lines);
      items.add(new Item(day.getKey(), "#" + source + " · " + day.getKey(), "Synced from Slack: #" + source, Text.sha256Hex(transcript), () -> transcript));
    }
    return items;
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(api), "files.slack.com");
  }
}
