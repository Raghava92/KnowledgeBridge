package com.knowledgebridge.mcp;

import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.integrations.ProviderError;
import com.knowledgebridge.secret.SecretCipher;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Outside MCP servers attached by an administrator (KnowledgeBridge as an MCP client). Each server is limited to chosen
 * access groups and to an allow-list of tool names; nobody else sees it. A tool the server marks read-only
 * ({@code readOnlyHint}) runs at once; any other tool becomes a pending approval that an administrator must accept before
 * it runs. Every listing, call, approval and rejection is audited. The server's bearer token is stored encrypted and is
 * never returned.
 */
@Service
public class McpServers {
  /** A server as the admin page shows it. */
  public record View(long id, String name, String url, List<String> groups, List<String> allowedTools, boolean enabled,
      boolean hasSecret, String protocolVersion, String lastError, String lastCheckedAt) {}

  /** A tool a person may use, with whether it needs approval. */
  public record Tool(String server, String name, String description, boolean readOnly, JsonNode inputSchema) {}

  /** An approval request or its outcome. */
  public record Approval(String id, String server, String tool, JsonNode arguments, String status, long requestedBy,
      JsonNode result, String createdAt) {}

  private record Stored(long id, String name, String url, byte[] secret, List<String> groups, List<String> allowed, boolean enabled) {}

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final SecretCipher cipher;
  private final McpClient client;
  private final AccessService access;
  private final AuditService audit;

  /** Plain wiring. */
  public McpServers(JdbcClient jdbc, ObjectMapper mapper, SecretCipher cipher, McpClient client, AccessService access, AuditService audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.cipher = cipher;
    this.client = client;
    this.access = access;
    this.audit = audit;
  }

  private List<String> strings(String json) {
    try {
      return mapper.readValue(json, new TypeReference<List<String>>() {});
    } catch (JacksonException e) {
      return List.of();
    }
  }

  private String json(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }

  private List<Stored> stored(String where, Map<String, Object> params) {
    var sql = jdbc.sql("SELECT id, name, url, auth_secret, group_ids::text, allowed_tools::text, enabled FROM mcp_servers " + where
        + " ORDER BY name");
    for (var p : params.entrySet()) sql = sql.param(p.getKey(), p.getValue());
    return sql.query((rs, i) -> new Stored(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBytes(4), strings(rs.getString(5)),
        strings(rs.getString(6)), rs.getBoolean(7))).list();
  }

  private Stored byName(String name) {
    return stored("WHERE name = :n", Map.of("n", name)).stream().findFirst().orElseThrow(com.knowledgebridge.web.NotFoundException::new);
  }

  /** Every attached server (administrators only). */
  public List<View> list() {
    return jdbc.sql("""
        SELECT id, name, url, group_ids::text, allowed_tools::text, enabled, auth_secret IS NOT NULL, protocol_version, last_error,
               last_checked_at FROM mcp_servers ORDER BY name""")
        .query((rs, i) -> new View(rs.getLong(1), rs.getString(2), rs.getString(3), strings(rs.getString(4)), strings(rs.getString(5)),
            rs.getBoolean(6), rs.getBoolean(7), rs.getString(8), rs.getString(9), rs.getString(10))).list();
  }

  /**
   * Adds or updates a server. {@code secret} null keeps the stored token, "" removes it. Rejects names outside
   * {@code [a-z0-9-]}, non-HTTPS or private URLs (EndpointGuard) and unknown groups.
   */
  public View save(KbPrincipal admin, String name, String url, String secret, List<String> groups, List<String> allowedTools,
      boolean enabled) {
    if (name == null || !name.matches("^[a-z0-9][a-z0-9-]{1,39}$")) throw new IllegalArgumentException("name");
    try {
      com.knowledgebridge.ai.EndpointGuard.checkUrl(java.net.URI.create(url));
    } catch (RuntimeException e) {
      throw new IllegalArgumentException("url");
    }
    List<String> cleanGroups = groups == null ? List.of() : groups.stream().map(String::strip).distinct().toList();
    if (!access.allGroups().containsAll(cleanGroups)) throw new IllegalArgumentException("group");
    List<String> tools = allowedTools == null ? List.of()
        : allowedTools.stream().map(String::strip).filter(t -> t.matches("^[A-Za-z0-9_.-]{1,128}$")).distinct().toList();
    jdbc.sql("""
        INSERT INTO mcp_servers(name, url, group_ids, allowed_tools, enabled) VALUES (:n, :u, CAST(:g AS jsonb), CAST(:t AS jsonb), :e)
        ON CONFLICT (name) DO UPDATE SET url = EXCLUDED.url, group_ids = EXCLUDED.group_ids,
               allowed_tools = EXCLUDED.allowed_tools, enabled = EXCLUDED.enabled""")
        .param("n", name).param("u", url).param("g", json(cleanGroups)).param("t", json(tools)).param("e", enabled).update();
    if (secret != null) {
      if (secret.isBlank()) {
        jdbc.sql("UPDATE mcp_servers SET auth_secret = NULL WHERE name = :n").param("n", name).update();
      } else {
        if (!cipher.available()) throw new Rejected("secret-key-missing");
        jdbc.sql("UPDATE mcp_servers SET auth_secret = :s WHERE name = :n")
            .param("s", cipher.encrypt(secret.strip(), "mcp-" + name)).param("n", name).update();
      }
    }
    audit.record(admin.id(), "mcp.server.save", name, url);
    return list().stream().filter(v -> v.name().equals(name)).findFirst().orElseThrow();
  }

  /** Detaches a server and its pending approvals. */
  public void remove(KbPrincipal admin, String name) {
    if (jdbc.sql("DELETE FROM mcp_servers WHERE name = :n").param("n", name).update() > 0) audit.record(admin.id(), "mcp.server.remove", name, null);
  }

  private McpClient.Session open(Stored server) {
    String bearer = server.secret() == null ? null : cipher.decrypt(server.secret(), "mcp-" + server.name());
    return client.open(server.url(), bearer);
  }

  private static String accountContext(Stored server, long userId) {
    return "mcp-" + server.name() + "-user-" + userId;
  }

  /** Opens a session as this person: with their own account's token when they linked one, else the workspace's token. */
  private McpClient.Session open(Stored server, long userId) {
    byte[] own = jdbc.sql("SELECT secret FROM mcp_account_tokens WHERE server_id = :s AND user_id = :u")
        .param("s", server.id()).param("u", userId).query(byte[].class).optional().orElse(null);
    return own == null ? open(server) : client.open(server.url(), cipher.decrypt(own, accountContext(server, userId)));
  }

  private Stored usableByName(KbPrincipal user, String serverName) {
    return usable(user).stream().filter(s -> s.name().equals(serverName)).findFirst()
        .orElseThrow(com.knowledgebridge.web.NotFoundException::new);
  }

  /** Whether this person linked their own account to the server. */
  public boolean accountLinked(long userId, String serverName) {
    return jdbc.sql("SELECT count(*) FROM mcp_account_tokens t JOIN mcp_servers s ON s.id = t.server_id"
        + " WHERE s.name = :n AND t.user_id = :u")
        .param("n", serverName).param("u", userId).query(Long.class).single() > 0;
  }

  /**
   * Links the person's own account: the token is tried first (the server must list its tools with it) and is stored
   * encrypted only when it works. Only for servers the person may use.
   */
  public void linkAccount(KbPrincipal user, String serverName, String token) {
    Stored server = usableByName(user, serverName);
    String clean = token == null ? "" : token.strip();
    if (clean.isEmpty() || clean.length() > 4096) throw new IllegalArgumentException("token");
    if (!cipher.available()) throw new Rejected("secret-key-missing");
    try {
      client.call(client.open(server.url(), clean), "tools/list", mapper.createObjectNode());
    } catch (ProviderError e) {
      audit.record(user.id(), "mcp.account.rejected", serverName, e.code());
      throw new Rejected(e.code());
    }
    jdbc.sql("""
        INSERT INTO mcp_account_tokens(server_id, user_id, secret) VALUES (:s, :u, :t)
        ON CONFLICT (server_id, user_id) DO UPDATE SET secret = EXCLUDED.secret, linked_at = now()""")
        .param("s", server.id()).param("u", user.id()).param("t", cipher.encrypt(clean, accountContext(server, user.id()))).update();
    audit.record(user.id(), "mcp.account.link", serverName, null);
  }

  /** Removes the person's own account; the server is then called with the workspace's token, if it has one. */
  public void unlinkAccount(KbPrincipal user, String serverName) {
    int removed = jdbc.sql("DELETE FROM mcp_account_tokens t USING mcp_servers s"
        + " WHERE s.id = t.server_id AND s.name = :n AND t.user_id = :u")
        .param("n", serverName).param("u", user.id()).update();
    if (removed > 0) audit.record(user.id(), "mcp.account.unlink", serverName, null);
  }

  /** One piece of text a server's search tool returned. */
  public record Found(String text) {}

  private static final List<String> QUERY_NAMES = List.of("query", "q", "search", "searchQuery", "keyword", "keywords", "text");

  /** The argument a search tool takes its words in: a well-known name, else its only required text field; null when unclear. */
  static String queryArgument(JsonNode schema) {
    JsonNode properties = schema.path("properties");
    for (String name : QUERY_NAMES) if ("string".equals(properties.path(name).path("type").asText())) return name;
    List<String> required = new ArrayList<>();
    for (JsonNode name : schema.path("required")) {
      if ("string".equals(properties.path(name.asText()).path("type").asText())) required.add(name.asText());
    }
    return required.size() == 1 ? required.get(0) : null;
  }

  /**
   * Searches one server for a question, as this person: its allowed, read-only search tool is called with the question and
   * the text it returns comes back in pieces. Empty when the server has no such tool, the person may not use it, or it
   * cannot be reached; nothing here waits for an approval.
   */
  public List<Found> search(KbPrincipal user, String serverName, String question, int maxPieces) {
    Stored server = usable(user).stream().filter(s -> s.name().equals(serverName)).findFirst().orElse(null);
    if (server == null) return List.of();
    try {
      McpClient.Session session = open(server, user.id());
      Tool tool = tools(server, client.call(session, "tools/list", mapper.createObjectNode()), true).stream()
          .filter(t -> t.readOnly() && t.name().toLowerCase(java.util.Locale.ROOT).contains("search")
              && queryArgument(t.inputSchema()) != null)
          .findFirst().orElse(null);
      if (tool == null) return List.of();
      var params = mapper.createObjectNode().put("name", tool.name());
      params.set("arguments", mapper.createObjectNode().put(queryArgument(tool.inputSchema()), question));
      JsonNode result = client.call(session, "tools/call", params);
      audit.record(user.id(), "mcp.search", serverName + "/" + tool.name(), result.path("isError").asBoolean(false) ? "tool error" : "ok");
      if (result.path("isError").asBoolean(false)) return List.of();
      List<Found> out = new ArrayList<>();
      for (JsonNode block : result.path("content")) {
        String text = block.path("text").asText("").strip();
        for (int at = 0; at < text.length() && out.size() < maxPieces; at += PIECE) {
          out.add(new Found(text.substring(at, Math.min(text.length(), at + PIECE))));
        }
      }
      return out;
    } catch (ProviderError e) {
      return List.of();
    }
  }

  private static final int PIECE = 1500;

  /** Connects, lists the server's tools and records the outcome (the admin page's test button). */
  public List<Tool> test(KbPrincipal admin, String name) {
    Stored server = byName(name);
    try {
      McpClient.Session session = open(server);
      List<Tool> tools = tools(server, client.call(session, "tools/list", mapper.createObjectNode()), false);
      jdbc.sql("UPDATE mcp_servers SET protocol_version = :v, last_error = NULL, last_checked_at = now() WHERE id = :i")
          .param("v", session.protocolVersion()).param("i", server.id()).update();
      audit.record(admin.id(), "mcp.server.test", name, tools.size() + " tool(s)");
      return tools;
    } catch (ProviderError e) {
      jdbc.sql("UPDATE mcp_servers SET last_error = :e, last_checked_at = now() WHERE id = :i").param("e", e.code())
          .param("i", server.id()).update();
      throw new Rejected(e.code());
    }
  }

  private List<Tool> tools(Stored server, JsonNode listing, boolean onlyAllowed) {
    List<Tool> out = new ArrayList<>();
    for (JsonNode tool : listing.path("tools")) {
      String toolName = tool.path("name").asText("");
      if (toolName.isEmpty() || (onlyAllowed && !server.allowed().contains(toolName))) continue;
      out.add(new Tool(server.name(), toolName, tool.path("description").asText(""),
          tool.path("annotations").path("readOnlyHint").asBoolean(false), tool.path("inputSchema")));
    }
    return out;
  }

  private List<Stored> usable(KbPrincipal user) {
    Set<String> groups = access.permittedSources(user);
    return stored("WHERE enabled", Map.of()).stream()
        .filter(s -> user.isAdmin() || s.groups().stream().anyMatch(groups::contains)).toList();
  }

  /** The allowed tools of every server this person may use. A server that cannot be reached is left out. */
  public List<Tool> toolsFor(KbPrincipal user) {
    List<Tool> out = new ArrayList<>();
    for (Stored server : usable(user)) {
      try {
        out.addAll(tools(server, client.call(open(server, user.id()), "tools/list", mapper.createObjectNode()), true));
      } catch (ProviderError e) {
        // unreachable servers are shown on the admin page with their last error
      }
    }
    return out;
  }

  /**
   * Calls a tool for a person. Read-only tools run now and return their result; others are queued as a pending approval
   * (the returned Approval has status pending). Rejects servers the person may not use and tools not on the allow-list.
   */
  public Approval call(KbPrincipal user, String serverName, String toolName, JsonNode arguments) {
    Stored server = usableByName(user, serverName);
    if (!server.allowed().contains(toolName)) throw new Rejected("tool-not-allowed");
    JsonNode args = arguments == null || !arguments.isObject() ? mapper.createObjectNode() : arguments;
    McpClient.Session session = open(server, user.id());
    Tool tool = tools(server, client.call(session, "tools/list", mapper.createObjectNode()), true).stream()
        .filter(t -> t.name().equals(toolName)).findFirst().orElseThrow(() -> new Rejected("tool-not-found"));
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO mcp_approvals(id, server_id, tool, arguments, requested_by) VALUES (:i, :s, :t, CAST(:a AS jsonb), :u)")
        .param("i", id).param("s", server.id()).param("t", toolName).param("a", json(args)).param("u", user.id()).update();
    if (!tool.readOnly()) {
      audit.record(user.id(), "mcp.call.requested", serverName + "/" + toolName, id.toString());
      return approval(id);
    }
    return execute(server, session, id, toolName, args, user.id(), "mcp.call");
  }

  private Approval execute(Stored server, McpClient.Session session, UUID id, String toolName, JsonNode args, long actor, String action) {
    var params = mapper.createObjectNode().put("name", toolName);
    params.set("arguments", args);
    try {
      // An approved call runs as the person who asked for it, with their own account when they linked one.
      JsonNode result = client.call(session == null ? open(server, requester(id)) : session, "tools/call", params);
      jdbc.sql("UPDATE mcp_approvals SET status = 'done', result = CAST(:r AS jsonb), decided_at = COALESCE(decided_at, now()) WHERE id = :i")
          .param("r", json(result)).param("i", id).update();
      audit.record(actor, action, server.name() + "/" + toolName, result.path("isError").asBoolean(false) ? "tool error" : "ok");
    } catch (ProviderError e) {
      jdbc.sql("UPDATE mcp_approvals SET status = 'failed', result = CAST(:r AS jsonb) WHERE id = :i")
          .param("r", json(Map.of("error", e.code()))).param("i", id).update();
      audit.record(actor, action, server.name() + "/" + toolName, "failed: " + e.code());
    }
    return approval(id);
  }

  private long requester(UUID id) {
    return jdbc.sql("SELECT requested_by FROM mcp_approvals WHERE id = :i").param("i", id).query(Long.class).single();
  }

  /** Accepts (runs) or rejects a pending call. Administrators only; the requester cannot approve their own call. */
  public Approval decide(KbPrincipal admin, UUID id, boolean approve) {
    Approval pending = approval(id);
    if (!"pending".equals(pending.status())) throw new Rejected("not-pending");
    if (pending.requestedBy() == admin.id()) throw new Rejected("own-request");
    jdbc.sql("UPDATE mcp_approvals SET status = :s, decided_by = :u, decided_at = now() WHERE id = :i AND status = 'pending'")
        .param("s", approve ? "approved" : "rejected").param("u", admin.id()).param("i", id).update();
    if (!approve) {
      audit.record(admin.id(), "mcp.call.rejected", pending.server() + "/" + pending.tool(), id.toString());
      return approval(id);
    }
    return execute(byName(pending.server()), null, id, pending.tool(), pending.arguments(), admin.id(), "mcp.call.approved");
  }

  private static final String APPROVAL_SQL = """
      SELECT a.id, s.name, a.tool, a.arguments::text, a.status, a.requested_by, a.result::text, a.created_at
        FROM mcp_approvals a JOIN mcp_servers s ON s.id = a.server_id""";

  private Approval mapApproval(java.sql.ResultSet rs) throws java.sql.SQLException {
    try {
      String result = rs.getString(7);
      return new Approval(rs.getString(1), rs.getString(2), rs.getString(3), mapper.readTree(rs.getString(4)), rs.getString(5),
          rs.getLong(6), result == null ? null : mapper.readTree(result), rs.getString(8));
    } catch (JacksonException e) {
      throw new java.sql.SQLException(e);
    }
  }

  /** One request by id. */
  public Approval approval(UUID id) {
    return jdbc.sql(APPROVAL_SQL + " WHERE a.id = :i").param("i", id).query((rs, i) -> mapApproval(rs)).optional()
        .orElseThrow(com.knowledgebridge.web.NotFoundException::new);
  }

  /** Pending requests for administrators, or the person's own recent requests. */
  public List<Approval> approvals(KbPrincipal user, boolean pendingOnly) {
    String where = pendingOnly ? " WHERE a.status = 'pending'" : " WHERE a.requested_by = :u";
    var sql = jdbc.sql(APPROVAL_SQL + where + " ORDER BY a.created_at DESC LIMIT 100");
    if (!pendingOnly) sql = sql.param("u", user.id());
    return sql.query((rs, i) -> mapApproval(rs)).list();
  }
}
