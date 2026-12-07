package com.knowledgebridge.webhooks;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.ai.EndpointGuard;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.web.NotFoundException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Outgoing webhooks. Each subscribed event is POSTed as JSON to the administrator's HTTPS endpoint with three headers:
 * {@code KB-Event} (the type), {@code KB-Delivery} (a fresh id) and {@code KB-Signature: t=<unix seconds>,v1=<hex>}, where
 * v1 is HMAC-SHA256 over {@code t + "." + body} with the webhook's secret. Receivers recompute it and reject a delivery
 * older than five minutes. Every send passes {@link EndpointGuard} (https, public addresses only), so a webhook cannot reach
 * the server's own network. Deliveries run on virtual threads and are tried up to three times; the outcome is kept per
 * webhook. Delivery is at-least-once: receivers de-duplicate by {@code KB-Delivery}.
 *
 * <p>Extension point: publish a {@link KbEvent} from any service with Spring's ApplicationEventPublisher and add its type
 * to {@link KbEvent#SUBSCRIBABLE}; a durable outbox table can replace the in-memory retries for guaranteed delivery.
 */
@Service
public class Webhooks {
  private static final Logger log = LoggerFactory.getLogger(Webhooks.class);
  private static final int ATTEMPTS = 3;
  private static final int MAX_HOOKS = 50;

  /** One webhook as the admin page shows it; the secret is never included. */
  public record View(String id, String name, String url, List<String> events, boolean enabled, String lastStatus,
      String lastDeliveredAt, int consecutiveFailures) {}

  /** A new webhook and its signing secret, shown this once. */
  public record Created(View webhook, String secret) {}

  private record Target(UUID id, String url, byte[] secret) {}

  private final JdbcClient jdbc;
  private final SecretCipher cipher;
  private final ObjectMapper mapper;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
      .followRedirects(HttpClient.Redirect.NEVER).build();
  private final ExecutorService sends = Executors.newVirtualThreadPerTaskExecutor();
  private final SecureRandom random = new SecureRandom();

  public Webhooks(JdbcClient jdbc, SecretCipher cipher, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.cipher = cipher;
    this.mapper = mapper;
  }

  /** Every webhook, newest first. */
  public List<View> list() {
    return jdbc.sql("SELECT id, name, url, events, enabled, last_status, last_delivered_at, consecutive_failures FROM webhooks "
            + "ORDER BY created_at DESC")
        .query((rs, i) -> {
          OffsetDateTime at = rs.getObject("last_delivered_at", OffsetDateTime.class);
          return new View(rs.getString("id"), rs.getString("name"), rs.getString("url"),
              List.of((String[]) rs.getArray("events").getArray()), rs.getBoolean("enabled"), rs.getString("last_status"),
              at == null ? null : at.toInstant().toString(), rs.getInt("consecutive_failures"));
        }).list();
  }

  /** Validates the URL and events, generates the secret and stores it encrypted. */
  public Created create(String name, String url, List<String> events) {
    if (name == null || name.isBlank() || name.strip().length() > 120) throw new Rejected("name");
    if (events == null || events.isEmpty() || !KbEvent.SUBSCRIBABLE.containsAll(events)) throw new Rejected("webhook-events");
    URI uri = checked(url);
    if (!cipher.available()) throw new Rejected("secret-key-missing");
    if (jdbc.sql("SELECT count(*) FROM webhooks").query(Long.class).single() >= MAX_HOOKS) throw new Rejected("too-many");
    UUID id = UUID.randomUUID();
    byte[] raw = new byte[32];
    random.nextBytes(raw);
    String secret = "whsec_" + Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    jdbc.sql("INSERT INTO webhooks(id, name, url, secret, events) VALUES (:id, :name, :url, :secret, :events)")
        .param("id", id).param("name", name.strip()).param("url", uri.toString())
        .param("secret", cipher.encrypt(secret, owner(id))).param("events", events.stream().distinct().sorted().toArray(String[]::new))
        .update();
    return new Created(list().stream().filter(v -> v.id().equals(id.toString())).findFirst().orElseThrow(), secret);
  }

  /** Removes a webhook; false when there was none. */
  public boolean delete(UUID id) {
    return jdbc.sql("DELETE FROM webhooks WHERE id = :id").param("id", id).update() > 0;
  }

  /** Sends a {@code webhook.test} event now and returns the outcome ("200", "http-404", "unreachable", ...). */
  public String test(UUID id) {
    Target target = targets("id = :id", Map.of("id", id)).stream().findFirst().orElseThrow(NotFoundException::new);
    return deliver(target, KbEvent.now(KbEvent.TEST, Map.of("webhook", id.toString())), 1);
  }

  /** Delivers an event to every enabled webhook subscribed to it, in the background. */
  @EventListener
  public void on(KbEvent event) {
    if (!KbEvent.SUBSCRIBABLE.contains(event.type())) return;
    List<Target> targets;
    try {
      targets = targets("enabled AND :type = ANY(events)", Map.of("type", event.type()));
    } catch (RuntimeException e) {
      log.warn("Webhook lookup failed: {}", e.getClass().getSimpleName());
      return;
    }
    for (Target target : targets) sends.execute(() -> deliver(target, event, ATTEMPTS));
  }

  private List<Target> targets(String where, Map<String, Object> params) {
    var statement = jdbc.sql("SELECT id, url, secret FROM webhooks WHERE " + where);
    for (Map.Entry<String, Object> param : params.entrySet()) statement = statement.param(param.getKey(), param.getValue());
    return statement.query((rs, i) -> new Target(rs.getObject("id", UUID.class), rs.getString("url"), rs.getBytes("secret")))
        .list();
  }

  private String deliver(Target target, KbEvent event, int attempts) {
    String outcome = "unreachable";
    try {
      String body = body(event);
      String secret = cipher.decrypt(target.secret(), owner(target.id()));
      for (int attempt = 1; attempt <= attempts; attempt++) {
        outcome = send(target, event, body, secret);
        if (outcome.startsWith("2")) break;
        if (attempt < attempts) Thread.sleep(1000L * attempt * attempt);
      }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    } catch (RuntimeException e) {
      outcome = "failed";
    }
    boolean ok = outcome.startsWith("2");
    jdbc.sql("UPDATE webhooks SET last_status = :status, last_delivered_at = now(), consecutive_failures = "
            + (ok ? "0" : "consecutive_failures + 1") + " WHERE id = :id")
        .param("status", outcome).param("id", target.id()).update();
    return outcome;
  }

  private String send(Target target, KbEvent event, String body, String secret) throws InterruptedException {
    try {
      URI uri = checked(target.url());
      long now = System.currentTimeMillis() / 1000;
      HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(10))
          .header("Content-Type", "application/json").header("KB-Event", event.type())
          .header("KB-Delivery", UUID.randomUUID().toString()).header("KB-Signature", "t=" + now + ",v1=" + sign(secret, now, body))
          .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build();
      int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
      return status >= 200 && status < 300 ? String.valueOf(status) : "http-" + status;
    } catch (Rejected e) {
      return "blocked";
    } catch (java.io.IOException e) {
      return "unreachable";
    }
  }

  /** {@code t + "." + body} signed with HMAC-SHA256, as lowercase hex; public so receivers' tests can reuse it. */
  public static String sign(String secret, long t, String body) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return HexFormat.of().formatHex(mac.doFinal((t + "." + body).getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("HmacSHA256 unavailable", e);
    }
  }

  private String body(KbEvent event) {
    Map<String, Object> json = new LinkedHashMap<>();
    json.put("type", event.type());
    json.put("at", event.at().toString());
    json.put("data", event.data());
    try {
      return mapper.writeValueAsString(json);
    } catch (JacksonException e) {
      throw new IllegalStateException("Event not serializable", e);
    }
  }

  private static URI checked(String url) {
    URI uri;
    try {
      uri = URI.create(url == null ? "" : url.strip());
    } catch (IllegalArgumentException e) {
      throw new Rejected("url");
    }
    try {
      EndpointGuard.checkUrl(uri);
    } catch (EndpointGuard.EndpointRejected e) {
      throw new Rejected("url");
    }
    return uri;
  }

  private static String owner(UUID id) {
    return "webhook:" + id;
  }
}
