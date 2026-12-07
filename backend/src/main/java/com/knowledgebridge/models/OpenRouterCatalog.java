package com.knowledgebridge.models;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * OpenRouter's public model list, used only to compare published prices with configured ones. The address is a
 * constant (never configurable or user supplied), redirects are not followed, no credentials are sent, and the list is
 * cached for ten minutes.
 */
@Component
public class OpenRouterCatalog {
  static final String URL = "https://openrouter.ai/api/v1/models";
  private static final Duration TTL = Duration.ofMinutes(10);
  private static final int MAX_BYTES = 16 * 1024 * 1024;

  private final ObjectMapper mapper;
  private final HttpClient http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(8)).build();
  private volatile Map<String, JsonNode> cache;
  private volatile Instant loaded = Instant.EPOCH;

  public OpenRouterCatalog(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  /** Model id to its pricing node; null when the list cannot be fetched. */
  public synchronized Map<String, JsonNode> prices() {
    if (cache != null && Instant.now().isBefore(loaded.plus(TTL))) return cache;
    try {
      HttpResponse<InputStream> response = http.send(HttpRequest.newBuilder(URI.create(URL)).timeout(Duration.ofSeconds(25)).GET().build(),
          HttpResponse.BodyHandlers.ofInputStream());
      if (response.statusCode() != 200) return cache;
      byte[] data;
      try (InputStream in = response.body()) {
        data = in.readNBytes(MAX_BYTES + 1);
      }
      if (data.length > MAX_BYTES) return cache;
      Map<String, JsonNode> prices = new HashMap<>();
      for (JsonNode model : mapper.readTree(data).path("data")) {
        if (model.hasNonNull("id") && model.has("pricing")) prices.put(model.get("id").asText(), model.get("pricing"));
      }
      cache = prices;
      loaded = Instant.now();
      return cache;
    } catch (IOException e) {
      return cache; // a stale list is better than none; null when we never had one
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return cache;
    }
  }
}
