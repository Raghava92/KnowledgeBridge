package com.knowledgebridge.integrations;

import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.appearance.AppearanceService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.mcp.McpServers;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One plugin, two ways to connect. The API connection reads a JSON list endpoint into knowledge (a REST connector synced
 * by the REST / JSON engine into the chosen group); the MCP connection lets the assistant use a server's tools (with
 * the existing approvals and audit). A plugin may have both set up, but exactly one is active: switching makes the
 * other stop (the connector leaves the sync, the MCP server is switched off). Built-in plugins keep their own sync as
 * their API connection and can add an MCP connection the same way. Keys and tokens are stored encrypted by the
 * connector and server stores; nothing here returns them.
 */
@Service
public class PluginProfiles {
  /** The API connection as shown to administrators (no key). */
  public record Api(String listUrl, String itemsPointer, String idField, String titleField, String textField,
      String versionField, String nextPointer, String authHeader, boolean hasKey, String groupId) {}

  /** The MCP connection as shown to administrators (no key). */
  public record Mcp(String url, List<String> groups, List<String> allowedTools, boolean hasKey) {}

  /**
   * A plugin. {@code api}/{@code mcp} are null when not set up, and always null for people who are not administrators.
   * {@code account} is the viewer's own account on a plugin that runs through MCP: "linked", "available" (can be linked) or
   * null (the plugin has no personal account).
   */
  public record Profile(String key, boolean custom, String name, String homepage, String description, String icon,
      boolean enabled, String active, Api api, Mcp mcp, String account) {
    Profile withAccount(String value) {
      return new Profile(key, custom, name, homepage, description, icon, enabled, active, api, mcp, value);
    }
  }

  /** The API connection as sent; {@code key} null keeps the stored key, "" removes it. A blank list URL removes it. */
  public record ApiInput(String listUrl, String itemsPointer, String idField, String titleField, String textField,
      String versionField, String nextPointer, String authHeader, String key, String groupId) {
    /** Names the connector by its URL only, so the key never reaches a log line. */
    @Override
    public String toString() {
      return "ApiInput[" + listUrl + "]";
    }
  }

  /** The MCP connection as sent; {@code key} as for {@link ApiInput}. A blank server URL removes it. */
  public record McpInput(String url, List<String> groups, List<String> allowedTools, String key) {
    /** Names the server by its URL only, so the key never reaches a log line. */
    @Override
    public String toString() {
      return "McpInput[" + url + "]";
    }
  }

  /** A whole plugin as sent by the add or configure form. */
  public record Input(String name, String homepage, String description, ApiInput api, McpInput mcp, String active) {}

  private record Row(String key, boolean custom, String name, String homepage, String description, String apiConnector,
      String mcpServer, String active, boolean enabled) {}

  private static final String REST = "rest";

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final RestConnectors connectors;
  private final McpServers servers;
  private final AppearanceService appearance;
  private final AuditService audit;

  /** Plain wiring. */
  public PluginProfiles(JdbcClient jdbc, ObjectMapper mapper, RestConnectors connectors, McpServers servers,
      AppearanceService appearance, AuditService audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.connectors = connectors;
    this.servers = servers;
    this.appearance = appearance;
    this.audit = audit;
  }

  // ---- reading -------------------------------------------------------------------------------------------------

  /** Custom plugins: all of them for administrators, only switched-on ones (without connection details) for others. */
  public List<Profile> listCustom(KbPrincipal viewer) {
    boolean admin = viewer != null && viewer.isAdmin();
    Map<String, AppearanceService.Look> looks = appearance.all(AppearanceService.Kind.PLUGIN);
    return rows("WHERE custom AND trashed_at IS NULL ORDER BY lower(name)", Map.of()).stream().filter(row -> admin || row.enabled())
        .map(row -> profile(row, looks, admin).withAccount(account(row, viewer))).toList();
  }

  private String account(Row row, KbPrincipal viewer) {
    if (viewer == null || row.mcpServer() == null || !"mcp".equals(row.active())) return null;
    return servers.accountLinked(viewer.id(), row.mcpServer()) ? "linked" : "available";
  }

  private String mcpServerOf(String key) {
    Row row = rows("WHERE key = :k AND custom AND enabled AND trashed_at IS NULL", Map.of("k", key == null ? "" : key)).stream()
        .findFirst().orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    if (row.mcpServer() == null || !"mcp".equals(row.active())) throw new Rejected("no-personal-account");
    return row.mcpServer();
  }

  /** Links the person's own account (a token the server accepts) to a switched-on plugin that runs through MCP. */
  public Profile linkAccount(KbPrincipal user, String key, String token) {
    servers.linkAccount(user, mcpServerOf(key), token);
    return listCustom(user).stream().filter(p -> p.key().equals(key)).findFirst().orElseThrow();
  }

  /** Removes the person's own account from a plugin; it then works with the workspace's shared key, if any. */
  public void unlinkAccount(KbPrincipal user, String key) {
    servers.unlinkAccount(user, mcpServerOf(key));
  }

  /** The MCP servers behind the switched-on plugins among these keys (plugins that run through MCP only), by plugin name. */
  public Map<String, String> mcpServers(java.util.Collection<String> keys) {
    Map<String, String> out = new java.util.LinkedHashMap<>();
    for (String key : keys) {
      rows("WHERE key = :k AND custom AND enabled AND trashed_at IS NULL", Map.of("k", key)).stream()
          .filter(row -> row.mcpServer() != null && "mcp".equals(row.active()))
          .forEach(row -> out.put(row.mcpServer(), row.name() == null ? key : row.name()));
    }
    return out;
  }

  /** One plugin with its connections (administrators); a built-in plugin with no row yet is shown as API only. */
  public Profile get(String key) {
    Map<String, AppearanceService.Look> looks = appearance.all(AppearanceService.Kind.PLUGIN);
    return profile(find(key), looks, true);
  }

  // ---- changing ------------------------------------------------------------------------------------------------

  /** Adds a custom plugin: its key comes from the name, then its connections are saved and the active one applied. */
  @Transactional
  public Profile create(KbPrincipal admin, Input input) {
    boolean api = input.api() != null && input.api().listUrl() != null && !input.api().listUrl().isBlank();
    boolean mcp = input.mcp() != null && input.mcp().url() != null && !input.mcp().url().isBlank();
    if (!api && !mcp) throw new Rejected("needs-connection");
    String name = cleanName(input.name());
    String key = uniqueKey(slug(name));
    jdbc.sql("INSERT INTO plugin_profiles(key, custom, name, homepage, description) VALUES (:k, TRUE, :n, :h, :d)")
        .param("k", key).param("n", name).param("h", homepage(input.homepage())).param("d", description(input.description()))
        .update();
    connections(admin, find(key), input);
    audit.record(admin.id(), "plugin.create", key, null);
    return get(key);
  }

  /** Changes a plugin's details (custom only) and connections (any plugin). */
  @Transactional
  public Profile update(KbPrincipal admin, String key, Input input) {
    Row row = ensure(key);
    if (row.custom()) {
      jdbc.sql("UPDATE plugin_profiles SET name = :n, homepage = :h, description = :d WHERE key = :k")
          .param("n", cleanName(input.name())).param("h", homepage(input.homepage())).param("d", description(input.description()))
          .param("k", key).update();
    } else if (input.name() != null) {
      // A built-in plugin is edited like an added one: its name (kept with its icon), home page and description.
      jdbc.sql("UPDATE plugin_profiles SET homepage = :h, description = :d WHERE key = :k")
          .param("h", homepage(input.homepage())).param("d", description(input.description())).param("k", key).update();
      String name = input.name().strip();
      String builtIn = IntegrationService.NAMES.get(key);
      AppearanceService.Look look = appearance.all(AppearanceService.Kind.PLUGIN).get(key);
      appearance.set(AppearanceService.Kind.PLUGIN, key, name.isEmpty() || name.equals(builtIn) ? null : cleanName(name),
          look == null ? null : look.icon());
    }
    connections(admin, find(key), input);
    audit.record(admin.id(), "plugin.update", key, null);
    return get(key);
  }

  /** Switches a custom plugin on or off for everyone. */
  @Transactional
  public Profile setEnabled(KbPrincipal admin, String key, boolean enabled) {
    Row row = find(key);
    if (!row.custom()) throw new Rejected("built-in-plugin");
    jdbc.sql("UPDATE plugin_profiles SET enabled = :e WHERE key = :k").param("e", enabled).param("k", key).update();
    apply(find(key));
    audit.record(admin.id(), enabled ? "plugin.enable" : "plugin.disable", key, null);
    return get(key);
  }

  /** Makes "api" or "mcp" the active connection; the chosen one must be set up. */
  @Transactional
  public Profile setActive(KbPrincipal admin, String key, String active) {
    Row row = ensure(key);
    activate(row, active);
    audit.record(admin.id(), "plugin.active", key, active);
    return get(key);
  }

  /** Removes a custom plugin with its connector and MCP server; items it synced leave on the next REST sync. */
  @Transactional
  public void remove(KbPrincipal admin, String key) {
    Row row = find(key);
    if (!row.custom()) throw new Rejected("built-in-plugin");
    if (row.apiConnector() != null) {
      setRestSource(row.apiConnector(), false);
      connectors.remove(admin, row.apiConnector());
    }
    if (row.mcpServer() != null) servers.remove(admin, row.mcpServer());
    jdbc.sql("DELETE FROM plugin_profiles WHERE key = :k").param("k", key).update();
    appearance.set(AppearanceService.Kind.PLUGIN, key, null, null);
    audit.record(admin.id(), "plugin.remove", key, null);
  }

  /** Re-applies a plugin's active connection after its built-in switch changed (a no-op without a profile). */
  public void refresh(String key) {
    rows("WHERE key = :k", Map.of("k", key)).stream().findFirst().ifPresent(this::apply);
  }

  /** A plugin in Trash or removed for good, as the Trash list shows it. */
  public record Trashed(String key, boolean custom, String name, String trashedAt) {}

  /** Moves any plugin to Trash: it is switched off and hidden until restored. */
  @Transactional
  public void trash(KbPrincipal admin, String key) {
    Row row = ensure(key);
    jdbc.sql("UPDATE plugin_profiles SET trashed_at = now(), enabled = FALSE WHERE key = :k").param("k", key).update();
    if (!row.custom()) jdbc.sql("UPDATE integrations SET enabled = FALSE WHERE provider = :p").param("p", key).update();
    apply(find(key));
    audit.record(admin.id(), "plugin.trash", key, null);
  }

  /** Brings a plugin back from Trash, still switched off. */
  @Transactional
  public Profile restore(KbPrincipal admin, String key) {
    find(key);
    jdbc.sql("UPDATE plugin_profiles SET trashed_at = NULL WHERE key = :k").param("k", key).update();
    audit.record(admin.id(), "plugin.restore", key, null);
    return get(key);
  }

  /** Plugins in Trash, newest first. */
  public List<Trashed> trashed() {
    Map<String, AppearanceService.Look> looks = appearance.all(AppearanceService.Kind.PLUGIN);
    return jdbc.sql("SELECT key FROM plugin_profiles WHERE trashed_at IS NOT NULL ORDER BY trashed_at DESC").query(String.class).list()
        .stream().map(key -> {
          Row row = find(key);
          String at = jdbc.sql("SELECT trashed_at FROM plugin_profiles WHERE key = :k").param("k", key)
              .query(java.time.OffsetDateTime.class).single().toInstant().toString();
          return new Trashed(key, row.custom(), profile(row, looks, false).name(), at);
        }).toList();
  }

  /**
   * Deletes a plugin for good. An added plugin goes with its connector and MCP server. A built-in one has every setting
   * cleared (sources, groups, connections, name and icon) and is marked removed, so it can be added back later.
   */
  @Transactional
  public void delete(KbPrincipal admin, String key) {
    Row row = find(key);
    if (row.custom()) {
      remove(admin, key);
      return;
    }
    if (row.mcpServer() != null) servers.remove(admin, row.mcpServer());
    jdbc.sql("UPDATE integrations SET enabled = FALSE, scopes = '[]', group_id = NULL, source_groups = '{}'::jsonb WHERE provider = :p")
        .param("p", key).update();
    jdbc.sql("""
        UPDATE plugin_profiles SET removed = TRUE, trashed_at = NULL, mcp_server = NULL, active = 'api', homepage = NULL,
               description = NULL WHERE key = :k""").param("k", key).update();
    appearance.set(AppearanceService.Kind.PLUGIN, key, null, null);
    audit.record(admin.id(), "plugin.delete", key, null);
  }

  /** Built-in plugins deleted for good, which can be added back. */
  public List<String> removedBuiltIns() {
    return jdbc.sql("SELECT key FROM plugin_profiles WHERE NOT custom AND removed ORDER BY key").query(String.class).list();
  }

  /** Adds a removed built-in plugin back, switched off and unconfigured. */
  @Transactional
  public Profile addBack(KbPrincipal admin, String key) {
    Row row = find(key);
    if (row.custom()) throw new Rejected("unknown-plugin");
    jdbc.sql("UPDATE plugin_profiles SET removed = FALSE WHERE key = :k").param("k", key).update();
    audit.record(admin.id(), "plugin.add-back", key, null);
    return get(key);
  }

  // ---- internals -----------------------------------------------------------------------------------------------

  private void connections(KbPrincipal admin, Row row, Input input) {
    String apiConnector = row.apiConnector();
    String mcpServer = row.mcpServer();
    if (row.custom() && input.api() != null) {
      ApiInput api = input.api();
      if (api.listUrl() == null || api.listUrl().isBlank()) {
        if (apiConnector != null) {
          setRestSource(apiConnector, false);
          connectors.remove(admin, apiConnector);
        }
        apiConnector = null;
      } else {
        connectors.save(admin, new RestConnectors.Config(row.key(), api.listUrl().strip(), api.itemsPointer(), api.idField(),
            api.titleField(), api.textField(), api.versionField(), api.nextPointer(), api.authHeader(), false), api.key());
        apiConnector = row.key();
        setRestGroup(apiConnector, api.groupId());
      }
    }
    if (input.mcp() != null) {
      McpInput mcp = input.mcp();
      String server = row.custom() ? row.key() : row.key() + "-mcp";
      if (mcp.url() == null || mcp.url().isBlank()) {
        if (mcpServer != null) servers.remove(admin, mcpServer);
        mcpServer = null;
      } else {
        List<String> groups = mcp.groups() == null || mcp.groups().isEmpty() ? List.of("kb-all") : mcp.groups();
        servers.save(admin, server, mcp.url().strip(), mcp.key(), groups, mcp.allowedTools(), false);
        mcpServer = server;
      }
    }
    jdbc.sql("UPDATE plugin_profiles SET api_connector = :a, mcp_server = :m WHERE key = :k")
        .param("a", apiConnector).param("m", mcpServer).param("k", row.key()).update();
    String wanted = input.active() == null || input.active().isBlank() ? find(row.key()).active() : input.active();
    Row saved = find(row.key());
    // Removing the active connection falls back to the other one when it exists.
    if ("mcp".equals(wanted) && saved.mcpServer() == null) wanted = "api";
    if ("api".equals(wanted) && saved.custom() && saved.apiConnector() == null && saved.mcpServer() != null) wanted = "mcp";
    activate(saved, wanted);
  }

  private void activate(Row row, String active) {
    String value = active == null ? "" : active.toLowerCase(Locale.ROOT);
    if (!value.equals("api") && !value.equals("mcp")) throw new Rejected("invalid-active");
    if (value.equals("mcp") && row.mcpServer() == null) throw new Rejected("needs-mcp");
    if (value.equals("api") && row.custom() && row.apiConnector() == null && row.mcpServer() != null) throw new Rejected("needs-api");
    jdbc.sql("UPDATE plugin_profiles SET active = :a WHERE key = :k").param("a", value).param("k", row.key()).update();
    apply(find(row.key()));
  }

  /** Makes the stores match the profile: only the active connection of a switched-on plugin is live. */
  private void apply(Row row) {
    boolean on = row.custom() ? row.enabled() : builtInEnabled(row.key());
    if (row.mcpServer() != null) {
      jdbc.sql("UPDATE mcp_servers SET enabled = :e WHERE name = :n").param("e", on && "mcp".equals(row.active()))
          .param("n", row.mcpServer()).update();
    }
    if (row.custom() && row.apiConnector() != null) setRestSource(row.apiConnector(), on && "api".equals(row.active()));
  }

  private boolean builtInEnabled(String provider) {
    return jdbc.sql("SELECT enabled FROM integrations WHERE provider = :p").param("p", provider).query(Boolean.class)
        .optional().orElse(false);
  }

  /** Adds the connector to, or removes it from, the REST / JSON plugin's sources. */
  private void setRestSource(String connector, boolean present) {
    jdbc.sql("INSERT INTO integrations(provider) VALUES (:p) ON CONFLICT (provider) DO NOTHING").param("p", REST).update();
    List<String> scopes = new ArrayList<>(readList(jdbc.sql("SELECT scopes FROM integrations WHERE provider = :p")
        .param("p", REST).query(String.class).single()));
    boolean has = scopes.contains(connector);
    if (present == has) return;
    if (present) scopes.add(connector);
    else scopes.remove(connector);
    jdbc.sql("UPDATE integrations SET scopes = :s, updated_at = now() WHERE provider = :p").param("s", write(scopes))
        .param("p", REST).update();
  }

  /** The access group the connector's items go to (S4: a per-source group on the REST / JSON plugin). */
  private void setRestGroup(String connector, String groupId) {
    jdbc.sql("INSERT INTO integrations(provider) VALUES (:p) ON CONFLICT (provider) DO NOTHING").param("p", REST).update();
    String raw = jdbc.sql("SELECT source_groups::text FROM integrations WHERE provider = :p").param("p", REST)
        .query(String.class).single();
    Map<String, String> groups = new HashMap<>(readMap(raw));
    String group = groupId == null || groupId.isBlank() ? null : groupId.strip();
    if (group != null && jdbc.sql("SELECT count(*) FROM access_groups WHERE id = :g AND deleted_at IS NULL").param("g", group)
        .query(Long.class).single() == 0) {
      throw new Rejected("unknown-group");
    }
    if (group == null) groups.remove(connector);
    else groups.put(connector, group);
    jdbc.sql("UPDATE integrations SET source_groups = CAST(:m AS jsonb) WHERE provider = :p").param("m", write(groups))
        .param("p", REST).update();
  }

  private Row ensure(String key) {
    Optional<Row> existing = rows("WHERE key = :k", Map.of("k", key)).stream().findFirst();
    if (existing.isPresent()) return existing.get();
    if (!IntegrationService.NAMES.containsKey(key)) throw new Rejected("unknown-plugin");
    jdbc.sql("INSERT INTO plugin_profiles(key, custom) VALUES (:k, FALSE) ON CONFLICT (key) DO NOTHING").param("k", key).update();
    return find(key);
  }

  private Row find(String key) {
    Optional<Row> existing = rows("WHERE key = :k", Map.of("k", key == null ? "" : key)).stream().findFirst();
    if (existing.isPresent()) return existing.get();
    if (key != null && IntegrationService.NAMES.containsKey(key)) {
      return new Row(key, false, null, null, null, null, null, "api", builtInEnabled(key));
    }
    throw new Rejected("unknown-plugin");
  }

  private List<Row> rows(String where, Map<String, ?> params) {
    var query = jdbc.sql("SELECT key, custom, name, homepage, description, api_connector, mcp_server, active, enabled"
        + " FROM plugin_profiles " + where);
    for (Map.Entry<String, ?> entry : params.entrySet()) query = query.param(entry.getKey(), entry.getValue());
    return query.query((rs, i) -> new Row(rs.getString(1), rs.getBoolean(2), rs.getString(3), rs.getString(4), rs.getString(5),
        rs.getString(6), rs.getString(7), rs.getString(8), rs.getBoolean(9))).list();
  }

  private Profile profile(Row row, Map<String, AppearanceService.Look> looks, boolean details) {
    AppearanceService.Look look = looks.get(row.key());
    String name = look != null && look.name() != null ? look.name()
        : row.name() != null ? row.name() : IntegrationService.NAMES.getOrDefault(row.key(), row.key());
    Api api = null;
    Mcp mcp = null;
    if (details) {
      if (row.apiConnector() != null) {
        api = connectors.find(row.apiConnector()).map(c -> new Api(c.listUrl(), c.itemsPointer(), c.idField(), c.titleField(),
            c.textField(), c.versionField(), c.nextPointer(), c.authHeader(), c.hasSecret(), restGroup(row.apiConnector())))
            .orElse(null);
      }
      if (row.mcpServer() != null) {
        mcp = servers.list().stream().filter(v -> v.name().equals(row.mcpServer())).findFirst()
            .map(v -> new Mcp(v.url(), v.groups(), v.allowedTools(), v.hasSecret())).orElse(null);
      }
    }
    boolean enabled = row.custom() ? row.enabled() : builtInEnabled(row.key());
    return new Profile(row.key(), row.custom(), name, row.homepage(), row.description(), look == null ? null : look.icon(),
        enabled, row.active(), api, mcp, null);
  }

  private String restGroup(String connector) {
    String raw = jdbc.sql("SELECT source_groups::text FROM integrations WHERE provider = :p").param("p", REST)
        .query(String.class).optional().orElse(null);
    return readMap(raw).get(connector);
  }

  private static String cleanName(String name) {
    String clean = name == null ? "" : name.strip();
    if (clean.isEmpty() || clean.length() > 60) throw new IllegalArgumentException("name");
    return clean;
  }

  private static String homepage(String value) {
    if (value == null || value.isBlank()) return null;
    String clean = value.strip();
    try {
      URI uri = URI.create(clean);
      if (clean.length() > 500 || uri.getHost() == null || !List.of("https", "http").contains(String.valueOf(uri.getScheme()))) {
        throw new IllegalArgumentException("homepage");
      }
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("homepage");
    }
    return clean;
  }

  private static String description(String value) {
    if (value == null || value.isBlank()) return null;
    String clean = value.strip();
    if (clean.length() > 300) throw new IllegalArgumentException("description");
    return clean;
  }

  /** "Google Drive" becomes "google-drive": lower case letters, digits and single dashes, 2 to 40 characters. */
  static String slug(String name) {
    String base = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "")
        .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
    if (base.length() > 34) base = base.substring(0, 34).replaceAll("-+$", "");
    if (base.length() < 2 || !Character.isLetterOrDigit(base.charAt(0))) base = "plugin" + (base.isEmpty() ? "" : "-" + base);
    return base;
  }

  /** The slug, or the slug with -2, -3, ... when a plugin, connector, MCP server or built-in already uses it. */
  private String uniqueKey(String base) {
    for (int n = 1; n < 100; n++) {
      String candidate = n == 1 ? base : base + "-" + n;
      boolean taken = IntegrationService.NAMES.containsKey(candidate) || connectors.find(candidate).isPresent()
          || servers.list().stream().anyMatch(v -> v.name().equals(candidate))
          || jdbc.sql("SELECT count(*) FROM plugin_profiles WHERE key = :k").param("k", candidate).query(Long.class).single() > 0;
      if (!taken) return candidate;
    }
    throw new Rejected("name-taken");
  }

  private List<String> readList(String raw) {
    try {
      return raw == null ? List.of() : mapper.readValue(raw, new TypeReference<List<String>>() {});
    } catch (JacksonException e) {
      return List.of();
    }
  }

  private Map<String, String> readMap(String raw) {
    try {
      return raw == null ? Map.of() : mapper.readValue(raw, new TypeReference<Map<String, String>>() {});
    } catch (JacksonException e) {
      return Map.of();
    }
  }

  private String write(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }
}
