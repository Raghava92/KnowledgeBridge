package com.knowledgebridge.mcp;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.ai.EndpointGuard;
import com.knowledgebridge.integrations.ProviderError;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.stereotype.Component;

/**
 * A minimal MCP client for the Streamable HTTP transport. Each use opens a short session: {@code initialize},
 * {@code notifications/initialized}, then one request, carrying the {@code Mcp-Session-Id} the server returned and the
 * negotiated {@code MCP-Protocol-Version}. The server may answer a POST with JSON or with an event stream; both are read
 * (bounded in size and time). No redirects; the URL must pass EndpointGuard (public HTTPS hosts only).
 */
@Component
public class McpClient {
  /** What a session learned while starting. */
  public record Session(String url, String bearer, String sessionId, String protocolVersion) {}

  static final String VERSION = "2025-06-18";
  static final int MAX_BYTES = 4 * 1024 * 1024;
  private static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
      .connectTimeout(Duration.ofSeconds(8)).build();

  private final ObjectMapper mapper;
  private final AtomicLong ids = new AtomicLong();

  /** Plain wiring. */
  public McpClient(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  /** Starts a session. Throws ProviderError (unauthorized, rejected, unavailable) when the server cannot be used. */
  public Session open(String url, String bearer) {
    ObjectNode params = mapper.createObjectNode().put("protocolVersion", VERSION);
    params.putObject("capabilities");
    params.putObject("clientInfo").put("name", "knowledgebridge").put("version", "0.1.0");
    Session initial = new Session(url, bearer, null, VERSION);
    Exchange first = post(initial, request("initialize", params));
    JsonNode result = first.body().path("result");
    if (result.isMissingNode()) throw new ProviderError("rejected");
    Session session = new Session(url, bearer, first.sessionId(), result.path("protocolVersion").asText(VERSION));
    post(session, mapper.createObjectNode().put("jsonrpc", "2.0").put("method", "notifications/initialized"));
    return session;
  }

  /** Sends one request in an open session and returns its {@code result}; a JSON-RPC error becomes ProviderError(rejected). */
  public JsonNode call(Session session, String method, JsonNode params) {
    JsonNode reply = post(session, request(method, params)).body();
    if (reply.has("error")) throw new ProviderError("rejected");
    return reply.path("result");
  }

  private ObjectNode request(String method, JsonNode params) {
    ObjectNode message = mapper.createObjectNode().put("jsonrpc", "2.0").put("id", ids.incrementAndGet()).put("method", method);
    message.set("params", params);
    return message;
  }

  private record Exchange(JsonNode body, String sessionId) {}

  private Exchange post(Session session, JsonNode message) {
    try {
      URI uri = URI.create(session.url());
      EndpointGuard.checkUrl(uri);
      HttpRequest.Builder request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(60))
          .header("Content-Type", "application/json").header("Accept", "application/json, text/event-stream")
          .header("MCP-Protocol-Version", session.protocolVersion()).header("User-Agent", "KnowledgeBridge")
          .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(message)));
      if (session.bearer() != null && !session.bearer().isBlank()) request.header("Authorization", "Bearer " + session.bearer());
      if (session.sessionId() != null) request.header("Mcp-Session-Id", session.sessionId());
      HttpResponse<InputStream> response = HTTP.send(request.build(), HttpResponse.BodyHandlers.ofInputStream());
      byte[] data;
      try (InputStream in = response.body()) {
        data = in.readNBytes(MAX_BYTES + 1);
      }
      int status = response.statusCode();
      if (status == 401 || status == 403) throw new ProviderError("unauthorized");
      if (status == 202) return new Exchange(mapper.createObjectNode(), session.sessionId());
      if (data.length > MAX_BYTES || status < 200 || status >= 300) throw new ProviderError(status >= 500 ? "unavailable" : "rejected");
      String sessionId = response.headers().firstValue("mcp-session-id").orElse(session.sessionId());
      String type = response.headers().firstValue("content-type").orElse("");
      String text = new String(data, StandardCharsets.UTF_8);
      return new Exchange(type.startsWith("text/event-stream") ? fromEvents(text, message.path("id")) : mapper.readTree(text), sessionId);
    } catch (EndpointGuard.EndpointRejected e) {
      throw new ProviderError("rejected");
    } catch (IOException e) {
      throw new ProviderError("unavailable");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProviderError("unavailable");
    }
  }

  /** Picks the JSON-RPC response with our id out of a server-sent event stream. */
  private JsonNode fromEvents(String stream, JsonNode id) throws IOException {
    StringBuilder data = new StringBuilder();
    for (String line : (stream + "\n\n").split("\n", -1)) {
      if (line.startsWith("data:")) {
        data.append(line.substring(5).strip());
      } else if (line.isBlank() && !data.isEmpty()) {
        JsonNode event = mapper.readTree(data.toString());
        data.setLength(0);
        // Compare as text: the server may echo 7 as an int where this client sent a long (JSON has one number type).
        if (event.has("id") && event.path("id").asText().equals(id.asText())) return event;
      }
    }
    throw new ProviderError("rejected");
  }
}
