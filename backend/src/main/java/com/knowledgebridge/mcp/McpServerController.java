package com.knowledgebridge.mcp;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.query.RetrievalService;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * KnowledgeBridge as an MCP server over the Streamable HTTP transport: one endpoint, {@code POST /mcp}, JSON-RPC 2.0, answers
 * as {@code application/json} (the transport allows a plain JSON answer instead of an event stream). Clients authenticate
 * with a personal access token ({@code Authorization: Bearer kbp_...}); every tool runs with that person's own groups, so a
 * caller can never find more than they could in the app. Off unless {@code kb.mcp.server-enabled=true}.
 *
 * <p>Tools: {@code search_knowledge} (passages with item ids and titles) and {@code get_item} (one item's Markdown). Both
 * are read-only. Every call is audited. A browser Origin other than the configured public URL is refused (DNS rebinding).
 */
@RestController
public class McpServerController {
  static final List<String> VERSIONS = List.of("2025-11-25", "2025-06-18", "2025-03-26");
  static final int MAX_RESULTS = 10;
  static final int MAX_ITEM_CHARS = 200_000;

  private final ObjectMapper mapper;
  private final ApiTokens tokens;
  private final RetrievalService retrieval;
  private final KnowledgeRepository documents;
  private final AccessService access;
  private final AuditService audit;
  private final KnowledgeApi api;
  private final boolean enabled;
  private final String publicUrl;

  /** Plain wiring. */
  public McpServerController(ObjectMapper mapper, ApiTokens tokens, RetrievalService retrieval, KnowledgeRepository documents,
      AccessService access, AuditService audit, KnowledgeApi api, @Value("${kb.mcp.server-enabled:false}") boolean enabled,
      @Value("${KB_PUBLIC_URL:http://localhost:5173}") String publicUrl) {
    this.mapper = mapper;
    this.tokens = tokens;
    this.retrieval = retrieval;
    this.documents = documents;
    this.access = access;
    this.audit = audit;
    this.api = api;
    this.enabled = enabled;
    this.publicUrl = publicUrl.strip().replaceAll("/+$", "");
  }

  /** No server-initiated stream is offered, which the transport answers with 405. */
  @GetMapping("/mcp")
  ResponseEntity<Void> stream() {
    return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED).header(HttpHeaders.ALLOW, "POST").build();
  }

  @PostMapping(value = "/mcp", produces = MediaType.APPLICATION_JSON_VALUE)
  ResponseEntity<JsonNode> handle(@RequestBody JsonNode message,
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestHeader(value = HttpHeaders.ORIGIN, required = false) String origin) {
    if (!enabled) return ResponseEntity.notFound().build();
    if (origin != null && !origin.equals(publicUrl)) return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
    String bearer = authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7).strip() : null;
    Optional<KbPrincipal> caller = tokens.authenticate(bearer);
    if (caller.isEmpty()) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
          .header(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\"knowledgebridge\"").build();
    }
    if (!message.isObject()) return ResponseEntity.badRequest().body(error(null, -32600, "Batches are not supported"));
    JsonNode id = message.get("id");
    String method = message.path("method").asText("");
    if (id == null || id.isNull()) return ResponseEntity.accepted().build(); // a notification, e.g. notifications/initialized
    try {
      JsonNode result = switch (method) {
        case "initialize" -> initialize(message.path("params"));
        case "ping" -> mapper.createObjectNode();
        case "tools/list" -> toolList();
        case "tools/call" -> {
          api.admit(caller.get());
          yield call(caller.get(), message.path("params"));
        }
        default -> null;
      };
      if (result == null) return ResponseEntity.ok(error(id, -32601, "Method not found"));
      ObjectNode reply = mapper.createObjectNode().put("jsonrpc", "2.0");
      reply.set("id", id);
      reply.set("result", result);
      return ResponseEntity.ok(reply);
    } catch (IllegalArgumentException e) {
      return ResponseEntity.ok(error(id, -32602, "Invalid params: " + e.getMessage()));
    } catch (KnowledgeApi.RateLimited e) {
      return ResponseEntity.ok(error(id, -32000, "Rate limited: try again in " + e.retryAfterSeconds + " s"));
    }
  }

  private ObjectNode error(JsonNode id, int code, String text) {
    ObjectNode reply = mapper.createObjectNode().put("jsonrpc", "2.0");
    reply.set("id", id);
    reply.putObject("error").put("code", code).put("message", text);
    return reply;
  }

  private JsonNode initialize(JsonNode params) {
    String requested = params.path("protocolVersion").asText("");
    ObjectNode result = mapper.createObjectNode().put("protocolVersion", VERSIONS.contains(requested) ? requested : VERSIONS.get(0));
    result.putObject("capabilities").putObject("tools").put("listChanged", false);
    result.putObject("serverInfo").put("name", "knowledgebridge").put("version", "0.1.0");
    result.put("instructions", "Ask with ask_question for a cited answer, or search with search_knowledge and read an item "
        + "with get_item; list_folders shows what is available. "
        + "Results are limited to what the token owner may read. Cite item titles.");
    return result;
  }

  private JsonNode toolList() {
    ObjectNode result = mapper.createObjectNode();
    ArrayNode tools = result.putArray("tools");
    ObjectNode search = tools.addObject().put("name", "search_knowledge").put("title", "Search knowledge")
        .put("description", "Finds passages in the knowledge base that answer a question. Returns item ids, titles and text.");
    ObjectNode schema = search.putObject("inputSchema").put("type", "object");
    ObjectNode props = schema.putObject("properties");
    props.putObject("query").put("type", "string").put("description", "The question or keywords");
    props.putObject("limit").put("type", "integer").put("minimum", 1).put("maximum", MAX_RESULTS);
    schema.putArray("required").add("query");
    search.putObject("annotations").put("readOnlyHint", true).put("openWorldHint", false);
    ObjectNode get = tools.addObject().put("name", "get_item").put("title", "Read item")
        .put("description", "Returns the full Markdown of one knowledge item by id (from search_knowledge).");
    ObjectNode getSchema = get.putObject("inputSchema").put("type", "object");
    getSchema.putObject("properties").putObject("id").put("type", "string");
    getSchema.putArray("required").add("id");
    get.putObject("annotations").put("readOnlyHint", true).put("openWorldHint", false);
    ObjectNode ask = tools.addObject().put("name", "ask_question").put("title", "Ask a question")
        .put("description", "Answers a question from the knowledge base, the same way the app does, with exact quotes from the "
            + "items it cites. Says so when the knowledge base does not answer it.");
    ObjectNode askSchema = ask.putObject("inputSchema").put("type", "object");
    askSchema.putObject("properties").putObject("question").put("type", "string").put("description", "The question, in plain language");
    askSchema.putArray("required").add("question");
    ask.putObject("annotations").put("readOnlyHint", true).put("openWorldHint", false);
    ObjectNode list = tools.addObject().put("name", "list_folders").put("title", "List folders")
        .put("description", "Lists the knowledge folders the caller can read, with how many items each holds.");
    list.putObject("inputSchema").put("type", "object").putObject("properties");
    list.putObject("annotations").put("readOnlyHint", true).put("openWorldHint", false);
    return result;
  }

  private JsonNode ask(KbPrincipal user, JsonNode args) {
    KnowledgeApi.Answer answer = api.ask(user, args.path("question").asText(""));
    if ("gap".equals(answer.kind())) return text("The knowledge base does not answer this. " + answer.answer(), false);
    StringBuilder out = new StringBuilder(answer.answer().strip());
    if (!answer.citations().isEmpty()) {
      out.append("\n\nSources:");
      answer.citations().forEach(c -> out.append("\n- ").append(c.title()).append(" (id ").append(c.itemId()).append("): \"")
          .append(c.quote()).append('"').append(c.locator() == null ? "" : " [" + c.locator() + "]"));
    }
    return text(out.toString(), false);
  }

  private JsonNode folders(KbPrincipal user) {
    List<KnowledgeApi.FolderView> found = api.folders(user);
    if (found.isEmpty()) return text("No folders hold knowledge you can read.", false);
    StringBuilder out = new StringBuilder();
    found.forEach(f -> out.append("- ").append(f.name()).append(" (id ").append(f.id()).append(", ").append(f.items()).append(" item(s))\n"));
    return text(out.toString().strip(), false);
  }

  private JsonNode call(KbPrincipal user, JsonNode params) {
    String name = params.path("name").asText("");
    JsonNode args = params.path("arguments");
    return switch (name) {
      case "search_knowledge" -> search(user, args);
      case "get_item" -> item(user, args);
      case "ask_question" -> ask(user, args);
      case "list_folders" -> folders(user);
      default -> throw new IllegalArgumentException("unknown tool " + name);
    };
  }

  private JsonNode text(String body, boolean isError) {
    ObjectNode result = mapper.createObjectNode();
    result.putArray("content").addObject().put("type", "text").put("text", body);
    result.put("isError", isError);
    return result;
  }

  private JsonNode search(KbPrincipal user, JsonNode args) {
    List<KnowledgeApi.SearchHit> hits = api.search(user, args.path("query").asText(""), args.path("limit").asInt(5));
    if (hits.isEmpty()) return text("No matching knowledge was found.", false);
    StringBuilder out = new StringBuilder();
    for (KnowledgeApi.SearchHit hit : hits) {
      out.append("## ").append(hit.title()).append("\nid: ").append(hit.id()).append('\n');
      hit.passages().forEach(p -> out.append("> ").append(p.replace("\n", "\n> ")).append("\n\n"));
    }
    return text(out.toString().strip(), false);
  }

  private JsonNode item(KbPrincipal user, JsonNode args) {
    UUID id;
    try {
      id = UUID.fromString(args.path("id").asText(""));
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("id");
    }
    var found = api.item(user, id);
    if (found.isEmpty()) return text("No such item.", true);
    String markdown = (String) found.get().get("markdown");
    boolean cut = Boolean.TRUE.equals(found.get().get("truncated"));
    return text("# " + found.get().get("title") + "\n\n" + markdown + (cut ? "\n\n[truncated]" : ""), false);
  }
}
