package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Confluence Cloud spaces (sources are space keys). Pages are listed with a CQL search and their storage-format body is
 * read only when a page's version changed. Calls follow Atlassian's OAuth 2.0 (3LO) documentation (read 2026-10-21): the
 * accessible-resources endpoint gives the cloud id, REST calls go through api.atlassian.com/ex/confluence/{cloudId}.
 */
@Component
public class ConfluenceFetcher implements SourceFetcher {
  static final Pattern SPACE = Pattern.compile("^~?[A-Za-z0-9]{1,255}$");
  static final int MAX_PAGES = 20;
  static final int LIMIT = 50;

  private final ObjectMapper mapper;
  private final String api;

  public ConfluenceFetcher(ObjectMapper mapper, @Value("${kb.atlassian.api-base:https://api.atlassian.com}") String api) {
    this.mapper = mapper;
    this.api = api.strip().replaceAll("/+$", "");
  }

  @Override
  public String provider() {
    return "confluence";
  }

  @Override
  public boolean validSource(String source) {
    return SPACE.matcher(source.strip()).matches();
  }

  private JsonNode resource(String token) {
    return AtlassianSites.resource(mapper, api, token, "confluence");
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    String name = resource(token).path("name").asText("");
    return name.isEmpty() ? null : name;
  }

  @Override
  public List<Item> list(String token, String space) {
    String base = api + "/ex/confluence/" + ApiHttp.enc(resource(token).path("id").asText()) + "/wiki/rest/api/content";
    String cql = "space = \"" + space + "\" AND type = page";
    List<Item> items = new ArrayList<>();
    String cursor = "";
    for (int page = 0; page < MAX_PAGES; page++) {
      JsonNode json = ApiHttp.getJson(mapper, base + "/search?cql=" + ApiHttp.enc(cql) + "&expand=version&limit=" + LIMIT
          + (cursor.isEmpty() ? "" : "&cursor=" + ApiHttp.enc(cursor)), ApiHttp.bearer(token));
      for (JsonNode result : json.path("results")) {
        String id = result.path("id").asText();
        if (id.isEmpty()) continue;
        String url = base + "/" + ApiHttp.enc(id) + "?expand=body.storage";
        items.add(new Item(id, space + " · " + result.path("title").asText("Untitled"), "Synced from Confluence space " + space,
            result.path("version").path("number").asText("0"),
            () -> Text.html(ApiHttp.getJson(mapper, url, ApiHttp.bearer(token)).path("body").path("storage").path("value").asText(""))));
      }
      cursor = nextCursor(json.path("_links").path("next").asText(""));
      if (cursor.isEmpty()) break;
    }
    return items;
  }

  /** The search answers with a relative "next" link; only its cursor is reused, so the host never comes from the response. */
  static String nextCursor(String next) {
    Matcher match = Pattern.compile("[?&]cursor=([^&]+)").matcher(next);
    return match.find() ? java.net.URLDecoder.decode(match.group(1), java.nio.charset.StandardCharsets.UTF_8) : "";
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(api));
  }
}
