package com.knowledgebridge.integrations;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/** Bounded HTTP for plugin APIs: no redirects, timeouts, response size cap, and status codes reduced to {@link ProviderError}. */
public final class ApiHttp {
  public static final int MAX_BYTES = 8 * 1024 * 1024;

  private static final HttpClient CLIENT = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
      .connectTimeout(Duration.ofSeconds(8)).build();

  private ApiHttp() {}

  /** S8: the hosts the current sync of one source may call; empty when no sync is restricting this thread. */
  private static final ThreadLocal<java.util.Set<String>> HOSTS = new ThreadLocal<>();

  /**
   * Restricts this thread's plugin calls to {@code hosts} ("api.github.com", or "*.sharepoint.com" for any subdomain) until
   * {@link #unrestrict()}. A call to any other host fails with ProviderError "host-not-allowed" before it is sent.
   */
  public static void restrictTo(java.util.Set<String> hosts) {
    if (hosts == null) HOSTS.remove();
    else HOSTS.set(java.util.Set.copyOf(hosts));
  }

  /** Lifts {@link #restrictTo}. */
  public static void unrestrict() {
    HOSTS.remove();
  }

  static void checkHost(URI uri) {
    java.util.Set<String> allowed = HOSTS.get();
    if (allowed == null) return;
    String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
    for (String entry : allowed) {
      String rule = entry.toLowerCase(java.util.Locale.ROOT);
      if (rule.startsWith("*.") ? host.endsWith(rule.substring(1)) : host.equals(rule)) return;
    }
    throw new ProviderError("host-not-allowed");
  }

  public static byte[] send(HttpRequest request) {
    checkHost(request.uri());
    try {
      com.knowledgebridge.ai.EndpointGuard.checkUrl(request.uri());
      HttpResponse<InputStream> response = CLIENT.send(request, HttpResponse.BodyHandlers.ofInputStream());
      byte[] data;
      try (InputStream in = response.body()) {
        data = in.readNBytes(MAX_BYTES + 1);
      }
      if (data.length > MAX_BYTES) throw new ProviderError("rejected");
      int status = response.statusCode();
      if (status >= 200 && status < 300) return data;
      boolean exhausted = "0".equals(response.headers().firstValue("x-ratelimit-remaining").orElse(""));
      if (status == 401) throw new ProviderError("unauthorized");
      if (status == 429 || (status == 403 && (exhausted || response.headers().firstValue("retry-after").isPresent()))) {
        throw new ProviderError("rate-limited", retryAfter(response.headers().firstValue("retry-after").orElse(null)));
      }
      if (status == 404 || status == 403) throw new ProviderError("not-found");
      if (status >= 500) throw new ProviderError("unavailable");
      throw new ProviderError("rejected");
    } catch (com.knowledgebridge.ai.EndpointGuard.EndpointRejected e) {
      throw new ProviderError("rejected");
    } catch (IOException e) {
      throw new ProviderError("unavailable");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProviderError("unavailable");
    }
  }

  public static JsonNode getJson(ObjectMapper mapper, String url, Map<String, String> headers) {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).header("Accept", "application/json")
        .header("User-Agent", "KnowledgeBridge").GET();
    headers.forEach(request::header);
    return parse(mapper, send(request.build()));
  }

  public static byte[] getBytes(String url, Map<String, String> headers) {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30)).header("User-Agent", "KnowledgeBridge").GET();
    headers.forEach(request::header);
    return send(request.build());
  }

  /**
   * Streams a large file (a recording) to {@code target}, at most {@code maxBytes}. Follows one redirect, because Microsoft
   * Graph answers a drive item's /content with 302 to a short-lived pre-authenticated download URL; the redirect target is
   * checked by EndpointGuard and is fetched without the Authorization header.
   */
  public static void download(String url, Map<String, String> headers, java.nio.file.Path target, long maxBytes) {
    URI uri = URI.create(url);
    // The first request must go to an allowed host; a redirect it answers with is the provider's own choice.
    checkHost(uri);
    Map<String, String> sent = headers;
    for (int hop = 0; hop < 2; hop++) {
      try {
        com.knowledgebridge.ai.EndpointGuard.checkUrl(uri);
        HttpRequest.Builder request = HttpRequest.newBuilder(uri).timeout(Duration.ofMinutes(30)).header("User-Agent", "KnowledgeBridge").GET();
        sent.forEach(request::header);
        HttpResponse<InputStream> response = CLIENT.send(request.build(), HttpResponse.BodyHandlers.ofInputStream());
        int status = response.statusCode();
        if ((status == 302 || status == 303 || status == 307) && hop == 0) {
          response.body().close();
          String location = response.headers().firstValue("location").orElseThrow(() -> new ProviderError("rejected"));
          uri = uri.resolve(location);
          if (!"https".equals(uri.getScheme())) throw new ProviderError("rejected");
          sent = Map.of();
          continue;
        }
        try (InputStream in = response.body()) {
          if (status == 401) throw new ProviderError("unauthorized");
          if (status == 429) throw new ProviderError("rate-limited");
          if (status < 200 || status >= 300) throw new ProviderError(status >= 500 ? "unavailable" : "not-found");
          try (var out = java.nio.file.Files.newOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            int read;
            while ((read = in.read(buffer)) > 0) {
              total += read;
              if (total > maxBytes) throw new ProviderError("rejected");
              out.write(buffer, 0, read);
            }
          }
        }
        return;
      } catch (com.knowledgebridge.ai.EndpointGuard.EndpointRejected e) {
        throw new ProviderError("rejected");
      } catch (IOException e) {
        throw new ProviderError("unavailable");
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new ProviderError("unavailable");
      }
    }
    throw new ProviderError("rejected");
  }

  /**
   * Seconds to wait from an HTTP Retry-After value (RFC 9110 section 10.2.3: either delay seconds or an HTTP date), capped
   * at one day; 0 when absent or unreadable.
   */
  static long retryAfter(String value) {
    if (value == null || value.isBlank()) return 0;
    String v = value.strip();
    try {
      return Math.min(86_400, Math.max(0, Long.parseLong(v)));
    } catch (NumberFormatException notSeconds) {
      try {
        long wait = java.time.Duration.between(java.time.Instant.now(),
            java.time.ZonedDateTime.parse(v, java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME).toInstant()).getSeconds();
        return Math.min(86_400, Math.max(0, wait));
      } catch (java.time.format.DateTimeParseException notDate) {
        return 0;
      }
    }
  }

  public static JsonNode parse(ObjectMapper mapper, byte[] data) {
    try {
      return mapper.readTree(data);
    } catch (JacksonException e) {
      throw new ProviderError("rejected");
    }
  }

  public static String enc(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }

  public static Map<String, String> bearer(String token) {
    return Map.of("Authorization", "Bearer " + token);
  }
}
