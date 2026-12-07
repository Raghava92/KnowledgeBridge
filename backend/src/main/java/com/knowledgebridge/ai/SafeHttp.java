package com.knowledgebridge.ai;

import com.knowledgebridge.ai.LlmClient.ProviderException;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/** POST JSON with no redirects, a connect/read timeout and a response size cap. */
final class SafeHttp {
  static final int MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

  private static final HttpClient CLIENT = HttpClient.newBuilder()
      .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(8)).build();

  private SafeHttp() {}

  record Response(int status, String body) {}

  /** The provider's own short explanation of a refusal (": text"), for administrators; empty when none can be read. Never includes the request. */
  static String reason(String body, String secret) {
    try {
      var root = new tools.jackson.databind.ObjectMapper().readTree(body);
      var error = root.path("error");
      String text = error.isTextual() ? error.asText() : error.path("message").asText("");
      String raw = error.path("metadata").path("raw").asText("");
      if (!raw.isBlank() && !text.contains(raw)) text = text + " " + raw;
      text = text.replaceAll("\\s+", " ").strip();
      if (secret != null && !secret.isBlank()) text = text.replace(secret, "[key]");
      text = text.replaceAll("(?i)\\b(?:sk|pk|rk|or|hf|gsk|key)[-_][A-Za-z0-9_-]{8,}", "[key]").replaceAll("(?i)bearer\\s+\\S+", "bearer [key]");
      if (text.isEmpty()) return "";
      return ": " + (text.length() > 240 ? text.substring(0, 240) + "..." : text);
    } catch (Exception e) {
      return "";
    }
  }

  static Response postJson(String url, Map<String, String> headers, String body, int timeoutSeconds) {
    try {
      HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
          .timeout(Duration.ofSeconds(Math.max(5, Math.min(timeoutSeconds, 600))))
          .header("Content-Type", "application/json");
      headers.forEach(request::header);
      HttpResponse<InputStream> response = CLIENT.send(request.POST(HttpRequest.BodyPublishers.ofString(body)).build(),
          HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream in = response.body()) {
        byte[] data = in.readNBytes(MAX_RESPONSE_BYTES + 1);
        if (data.length > MAX_RESPONSE_BYTES) throw new ProviderException("response too large", null);
        return new Response(response.statusCode(), new String(data, StandardCharsets.UTF_8));
      }
    } catch (IOException e) {
      throw new ProviderException("provider unreachable", e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProviderException("interrupted", e);
    }
  }
}
