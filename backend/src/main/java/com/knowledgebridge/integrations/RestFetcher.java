package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * The {@code rest} plugin: each source is the name of a {@link RestConnectors} connector. The list URL is fetched (with the
 * connector's API key in its header), items are read at the items pointer, and further pages are followed through the next
 * pointer as long as they stay on the same host (at most 20 pages, 1000 items). Field names starting with "/" are JSON
 * Pointers into the item; others are top-level keys. Text that looks like HTML is reduced to plain text.
 */
@Component
public class RestFetcher implements SourceFetcher {
  static final int MAX_PAGES = 20;
  static final int MAX_ITEMS = 1000;

  private final ObjectMapper mapper;
  private final RestConnectors connectors;

  /** Plain wiring. */
  public RestFetcher(ObjectMapper mapper, RestConnectors connectors) {
    this.mapper = mapper;
    this.connectors = connectors;
  }

  @Override
  public String provider() {
    return "rest";
  }

  @Override
  public boolean validSource(String source) {
    return source.strip().matches(RestConnectors.NAME);
  }

  /** The plugin has no account of its own: each connector carries its own key. */
  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    return connectors.list().size() + " REST connector(s)";
  }

  static JsonNode field(JsonNode node, String field) {
    return field.startsWith("/") ? node.at(field) : node.path(field);
  }

  @Override
  public List<Item> list(String token, String source) {
    RestConnectors.Config config = connectors.find(source.strip()).orElseThrow(() -> new ProviderError("not-found"));
    Map<String, String> headers = new HashMap<>();
    connectors.secret(config.name()).ifPresent(secret -> headers.put(config.authHeader(), secret));
    String host = URI.create(config.listUrl()).getHost();
    List<Item> items = new ArrayList<>();
    String url = config.listUrl();
    for (int page = 0; page < MAX_PAGES && url != null && items.size() < MAX_ITEMS; page++) {
      JsonNode json = ApiHttp.getJson(mapper, url, headers);
      JsonNode list = config.itemsPointer().isEmpty() ? json : json.at(config.itemsPointer());
      for (JsonNode node : list) {
        if (items.size() >= MAX_ITEMS) break;
        String id = field(node, config.idField()).asText("");
        String text = field(node, config.textField()).asText("");
        if (id.isEmpty() || id.length() > 200 || text.isBlank()) continue;
        String title = field(node, config.titleField()).asText(id);
        String version = field(node, config.versionField()).asText("");
        String body = text.contains("</") ? Text.html(text) : text.strip();
        items.add(new Item(id, title, "Synced from REST connector " + config.name(), version.isEmpty() ? Text.sha256Hex(body) : version,
            () -> body));
      }
      String next = config.nextPointer().isEmpty() ? "" : json.at(config.nextPointer()).asText("");
      url = next.isEmpty() ? null : URI.create(url).resolve(next).toString();
      if (url != null && !host.equalsIgnoreCase(URI.create(url).getHost())) url = null;
    }
    return items;
  }

  /** A REST connector may call only the host of its own list URL. */
  @Override
  public java.util.Set<String> hosts(String source) {
    return connectors.find(source.strip()).map(c -> java.util.Set.of(SourceFetcher.hostOf(c.listUrl())))
        .orElse(java.util.Set.of());
  }
}
