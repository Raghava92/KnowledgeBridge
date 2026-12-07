package com.knowledgebridge.gbrain;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * JSON-RPC tools/call over GBrain's HTTP MCP endpoint. The server answers with SSE
 * ("event: message" + "data: {json-rpc}"); the tool payload is a JSON string in result.content[0].text.
 */
@Component
public class GbrainClient {
  private final GbrainProperties properties;
  private final GroupTokens tokens;
  private final ObjectMapper mapper;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  public GbrainClient(GbrainProperties properties, GroupTokens tokens, ObjectMapper mapper) {
    this.properties = properties;
    this.tokens = tokens;
    this.mapper = mapper;
  }

  public JsonNode call(String sourceId, String tool, Map<String, Object> arguments) {
    String token = tokens.tokenFor(sourceId).orElse(null);
    if (token == null || token.isBlank()) throw new GbrainException("no_token_for_source", true);
    try {
      String body = mapper.writeValueAsString(Map.of("jsonrpc", "2.0", "id", 1, "method", "tools/call",
          "params", Map.of("name", tool, "arguments", arguments)));
      HttpRequest request = HttpRequest.newBuilder(URI.create(properties.url()))
          .timeout(Duration.ofSeconds(90))
          .header("Authorization", "Bearer " + token)
          .header("Content-Type", "application/json")
          .header("Accept", "application/json, text/event-stream")
          .POST(HttpRequest.BodyPublishers.ofString(body)).build();
      HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() == 401 || response.statusCode() == 403 || response.statusCode() >= 500) {
        throw new GbrainException("http_" + response.statusCode(), true);
      }
      return unwrap(response.body());
    } catch (JacksonException e) {
      LOG.warn("GBrain reply could not be read for {}: {}", tool, e.getOriginalMessage());
      throw new GbrainException("bad_reply", true, e);
    } catch (IOException e) {
      LOG.warn("GBrain unreachable for {}: {}", tool, e.toString());
      throw new GbrainException("unreachable", true, e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new GbrainException("interrupted", true, e);
    }
  }

  private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(GbrainClient.class);

  private static String clip(String text) {
    String flat = text.replaceAll("\\s+", " ").strip();
    return flat.length() <= 300 ? flat : flat.substring(0, 300) + "…";
  }

  JsonNode unwrap(String payload) throws JacksonException {
    JsonNode rpc = mapper.readTree(eventData(payload));
    if (rpc.has("error")) {
      // GBrain's own reason, so a refused write can be diagnosed (it never contains the request token).
      LOG.warn("GBrain RPC error {}: {}", rpc.path("error").path("code").asText(), clip(rpc.path("error").path("message").asText("")));
      throw new GbrainException("rpc_" + rpc.path("error").path("code").asText("error"), false);
    }
    JsonNode result = rpc.path("result");
    String text = result.path("content").path(0).path("text").asText("");
    JsonNode parsed = parseText(text);
    if (result.path("isError").asBoolean(false)) {
      String code = parsed.path("code").asText("tool_error");
      // "page_not_found" is how deleting a document's sections learns it has reached the last one, so it is expected
      // (the caller handles it) and logged quietly; every other tool error is a warning.
      if ("page_not_found".equals(code)) LOG.debug("GBrain tool reply {}: {}", code, clip(text));
      else LOG.warn("GBrain tool error {}: {}", code, clip(text));
      throw new GbrainException(code, false);
    }
    return parsed;
  }

  /**
   * The JSON-RPC message in a reply: a plain JSON body as it is, or the last event's data lines of an event stream.
   * Only "data:" at the start of a line is an event field; the same text inside a passage is content.
   */
  static String eventData(String payload) {
    String body = payload.stripLeading();
    if (body.startsWith("{") || body.startsWith("[")) return body;
    StringBuilder data = new StringBuilder();
    StringBuilder last = new StringBuilder();
    for (String line : body.split("\r?\n", -1)) {
      if (line.isEmpty()) {
        if (!data.isEmpty()) { last.setLength(0); last.append(data); data.setLength(0); }
      } else if (line.startsWith("data:")) {
        if (!data.isEmpty()) data.append('\n');
        data.append(line.substring(line.startsWith("data: ") ? 6 : 5));
      }
    }
    return (data.isEmpty() ? last : data).toString();
  }

  private JsonNode parseText(String text) {
    try {
      return mapper.readTree(text);
    } catch (JacksonException e) {
      return mapper.getNodeFactory().textNode(text);
    }
  }
}
