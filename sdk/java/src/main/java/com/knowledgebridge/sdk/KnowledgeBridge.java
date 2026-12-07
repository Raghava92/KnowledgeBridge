package com.knowledgebridge.sdk;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * Client for one KnowledgeBridge server: {@code new KnowledgeBridge("https://kb.example.com", System.getenv("KB_TOKEN"))}.
 *
 * <p>Every call acts as the owner of the personal access token and sees only what that person can read in the app. Read
 * the token from an environment variable; never hard-code it. Instances are thread-safe.
 */
public final class KnowledgeBridge {
  private static final Pattern ITEM_ID = Pattern.compile("^[A-Za-z0-9-]{1,64}$");

  /** One quote that supports an answer; {@code locator} (page, section or timestamp) may be null. */
  public record Citation(String itemId, String title, String quote, String locator) {}

  /** A cited answer; {@code kind} is answer, gap (the knowledge base does not answer it) or reply (conversation). */
  public record Answer(String kind, String answer, List<Citation> citations) {}

  /** An item whose passages match a search, best first. */
  public record SearchHit(String id, String title, List<String> passages) {}

  /** One item as Markdown; {@code truncated} is true when the server shortened a very long item. */
  public record Item(String id, String title, String markdown, boolean truncated) {}

  /** A folder that holds knowledge the token owner can read; {@code parentId} is null at the top level. */
  public record Folder(String id, String name, long items, String parentId) {}

  /** The person the token acts as. */
  public record Owner(long id, String name, String email, String role) {}

  private final String base;
  private final String token;
  private final Duration timeout;
  private final HttpClient http;
  private final ObjectMapper json = JsonMapper.builder().build();

  /** A client with a 60-second limit per call. */
  public KnowledgeBridge(String baseUrl, String token) {
    this(baseUrl, token, Duration.ofSeconds(60));
  }

  /** A client with its own limit per call. */
  public KnowledgeBridge(String baseUrl, String token, Duration timeout) {
    String trimmed = baseUrl == null ? "" : baseUrl.strip().replaceAll("/+$", "");
    if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
      throw new IllegalArgumentException("baseUrl must start with https:// or http://");
    }
    if (token == null || token.isBlank()) throw new IllegalArgumentException("token is required");
    this.base = trimmed;
    this.token = token.strip();
    this.timeout = timeout;
    this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
  }

  /** A cited answer to {@code question}. */
  public Answer ask(String question) {
    JsonNode data = call("POST", "/api/v1/ask", json.writeValueAsString(Map.of("question", question)));
    List<Citation> citations = new ArrayList<>();
    for (JsonNode c : data.path("citations")) {
      citations.add(new Citation(c.path("itemId").asString(), c.path("title").asString(""), c.path("quote").asString(),
          c.path("locator").isNull() || c.path("locator").isMissingNode() ? null : c.path("locator").asString()));
    }
    return new Answer(data.path("kind").asString(), data.path("answer").asString(""), List.copyOf(citations));
  }

  /** Items whose passages answer {@code query}, best first; {@code limit} is kept between 1 and 10. */
  public List<SearchHit> search(String query, int limit) {
    String q = URLEncoder.encode(query, StandardCharsets.UTF_8);
    JsonNode data = call("GET", "/api/v1/search?q=" + q + "&limit=" + Math.max(1, Math.min(10, limit)), null);
    List<SearchHit> hits = new ArrayList<>();
    for (JsonNode hit : data.path("results")) {
      List<String> passages = new ArrayList<>();
      hit.path("passages").forEach(p -> passages.add(p.asString()));
      hits.add(new SearchHit(hit.path("id").asString(), hit.path("title").asString(), List.copyOf(passages)));
    }
    return List.copyOf(hits);
  }

  /** One item as Markdown. */
  public Item item(String itemId) {
    if (itemId == null || !ITEM_ID.matcher(itemId).matches()) throw new IllegalArgumentException("itemId must be an item's id");
    JsonNode data = call("GET", "/api/v1/items/" + itemId, null);
    return new Item(data.path("id").asString(), data.path("title").asString(), data.path("markdown").asString(),
        data.path("truncated").asBoolean(false));
  }

  /** Folders that hold knowledge the token owner can read. */
  public List<Folder> folders() {
    List<Folder> folders = new ArrayList<>();
    for (JsonNode f : call("GET", "/api/v1/folders", null).path("folders")) {
      folders.add(new Folder(f.path("id").asString(), f.path("name").asString(), f.path("items").asLong(),
          f.path("parentId").isNull() || f.path("parentId").isMissingNode() ? null : f.path("parentId").asString()));
    }
    return List.copyOf(folders);
  }

  /** The token's owner: a quick way to check that the address and token work. */
  public Owner me() {
    JsonNode data = call("GET", "/api/v1/me", null);
    return new Owner(data.path("id").asLong(), data.path("name").asString(), data.path("email").asString(),
        data.path("role").asString());
  }

  /** The server address only; the token is never part of the text, so logging a client is safe. */
  @Override
  public String toString() {
    return "KnowledgeBridge[" + base + ", token hidden]";
  }

  private JsonNode call(String method, String path, String body) {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout)
        .header("Authorization", "Bearer " + token).header("Accept", "application/json");
    if (body == null) request.GET();
    else request.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(body));
    HttpResponse<String> response;
    try {
      response = http.send(request.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    } catch (HttpTimeoutException e) {
      throw new KnowledgeBridgeException(0, "timeout", null);
    } catch (IOException e) {
      throw new KnowledgeBridgeException(0, "unreachable", null);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new KnowledgeBridgeException(0, "interrupted", null);
    }
    int status = response.statusCode();
    if (status < 200 || status >= 300) {
      Integer retry = response.headers().firstValue("Retry-After").filter(v -> v.strip().matches("\\d{1,6}"))
          .map(v -> Integer.valueOf(v.strip())).orElse(null);
      throw new KnowledgeBridgeException(status, errorCode(response.body()), retry);
    }
    try {
      return json.readTree(response.body().isEmpty() ? "{}" : response.body());
    } catch (JacksonException e) {
      throw new KnowledgeBridgeException(status, "invalid-response", null);
    }
  }

  private String errorCode(String body) {
    try {
      return json.readTree(body == null || body.isEmpty() ? "{}" : body).path("error").asString("error");
    } catch (JacksonException e) {
      return "error";
    }
  }
}
