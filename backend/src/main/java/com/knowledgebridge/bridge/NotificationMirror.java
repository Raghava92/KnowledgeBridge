package com.knowledgebridge.bridge;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.EndpointGuard;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Mirrors KnowledgeBridge notifications (reminders, security and system messages) into chat. Every minute, notifications of
 * the last day that were not mirrored yet go to the person's Slack direct message (chat.postMessage with the bot token
 * KB_SLACK_BOT_TOKEN, when their Slack account is linked and mirroring is on) and to their Teams Workflows URL (an Adaptive
 * Card). Each notification goes to each channel at most once, success or failure, so nobody is spammed by retries.
 */
@Service
public class NotificationMirror {
  private static final Logger log = LoggerFactory.getLogger(NotificationMirror.class);
  private static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
      .connectTimeout(Duration.ofSeconds(8)).build();
  static final int BATCH = 200;

  /** One notification waiting to be mirrored. */
  record Pending(UUID id, long userId, String kind, String title, String body) {}

  private final JdbcClient jdbc;
  private final BridgeLinks links;
  private final ObjectMapper mapper;
  private final String slackToken;
  private final String slackApi;
  private final String publicUrl;

  /** {@code slackApi} is overridable for tests. */
  public NotificationMirror(JdbcClient jdbc, BridgeLinks links, ObjectMapper mapper, @Value("${KB_SLACK_BOT_TOKEN:}") String slackToken,
      @Value("${kb.slack.api-base:https://slack.com/api}") String slackApi, @Value("${KB_PUBLIC_URL:http://localhost:5173}") String publicUrl) {
    this.jdbc = jdbc;
    this.links = links;
    this.mapper = mapper;
    this.slackToken = slackToken.strip();
    this.slackApi = slackApi.strip().replaceAll("/+$", "");
    this.publicUrl = publicUrl.strip().replaceAll("/+$", "");
  }

  private List<Pending> pending(String channel, String condition) {
    return jdbc.sql("""
        SELECT n.id, n.user_id, n.kind, n.title, n.body FROM notifications n
         WHERE n.created_at > now() - interval '1 day' AND %s
           AND NOT EXISTS (SELECT 1 FROM bridge_deliveries d WHERE d.notification_id = n.id AND d.channel = :c)
         ORDER BY n.created_at LIMIT %d""".formatted(condition, BATCH)).param("c", channel)
        .query((rs, i) -> new Pending(rs.getObject(1, UUID.class), rs.getLong(2), rs.getString(3), rs.getString(4), rs.getString(5)))
        .list();
  }

  private void record(UUID id, String channel, boolean ok) {
    jdbc.sql("INSERT INTO bridge_deliveries(notification_id, channel, status) VALUES (:n, :c, :s) ON CONFLICT DO NOTHING")
        .param("n", id).param("c", channel).param("s", ok ? "sent" : "failed").update();
  }

  /** One mirroring pass; public so tests can run it without waiting for the schedule. */
  @Scheduled(initialDelay = 30_000, fixedDelay = 60_000)
  public void run() {
    if (!slackToken.isEmpty()) {
      for (Pending n : pending("slack", """
          EXISTS (SELECT 1 FROM bridge_links l WHERE l.provider = 'slack' AND l.user_id = n.user_id)
          AND COALESCE((SELECT s.mirror_slack FROM bridge_settings s WHERE s.user_id = n.user_id), TRUE)""")) {
        record(n.id(), "slack", slack(n));
      }
    }
    for (Pending n : pending("teams", "EXISTS (SELECT 1 FROM bridge_settings s WHERE s.user_id = n.user_id AND s.teams_workflow_url IS NOT NULL)")) {
      record(n.id(), "teams", teams(n));
    }
  }

  private String text(Pending n) {
    return n.title() + (n.body() == null || n.body().isBlank() ? "" : "\n" + n.body().strip());
  }

  private boolean slack(Pending n) {
    String account = links.externalId("slack", n.userId()).orElse(null);
    if (account == null || account.indexOf(':') < 0) return false;
    String slackUser = account.substring(account.indexOf(':') + 1);
    String label = switch (n.kind()) {
      case "reminder" -> ":alarm_clock: Reminder";
      case "security" -> ":lock: Security";
      default -> ":bell: KnowledgeBridge";
    };
    try {
      JsonNode reply = post(slackApi + "/chat.postMessage", Map.of("Authorization", "Bearer " + slackToken),
          Map.of("channel", slackUser, "text", label + ": " + text(n) + "\n<" + publicUrl + "/notifications|Open in KnowledgeBridge>"));
      return reply != null && reply.path("ok").asBoolean(false);
    } catch (RuntimeException e) {
      log.warn("Slack mirror failed: {}", e.getClass().getSimpleName());
      return false;
    }
  }

  private boolean teams(Pending n) {
    String url = links.teamsUrl(n.userId()).orElse(null);
    if (url == null || !BridgeLinks.workflowUrl(url) && !url.startsWith("http://localhost:")) return false;
    Map<String, Object> card = Map.of("type", "AdaptiveCard", "version", "1.4", "$schema", "http://adaptivecards.io/schemas/adaptive-card.json",
        "body", List.of(Map.of("type", "TextBlock", "text", n.title(), "weight", "Bolder", "wrap", true),
            Map.of("type", "TextBlock", "text", n.body() == null ? "" : n.body(), "wrap", true)),
        "actions", List.of(Map.of("type", "Action.OpenUrl", "title", "Open in KnowledgeBridge", "url", publicUrl + "/notifications")));
    try {
      post(url, Map.of(), Map.of("type", "message", "attachments",
          List.of(Map.of("contentType", "application/vnd.microsoft.card.adaptive", "content", card))));
      return true;
    } catch (RuntimeException e) {
      log.warn("Teams mirror failed: {}", e.getClass().getSimpleName());
      return false;
    }
  }

  private JsonNode post(String url, Map<String, String> headers, Object body) {
    try {
      URI uri = URI.create(url);
      EndpointGuard.checkUrl(uri);
      HttpRequest.Builder request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(15)).header("Content-Type", "application/json; charset=utf-8")
          .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)));
      headers.forEach(request::header);
      HttpResponse<String> response = HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() < 200 || response.statusCode() >= 300) throw new IllegalStateException("status " + response.statusCode());
      String text = response.body();
      return text == null || text.isBlank() ? null : mapper.readTree(text);
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(e);
    }
  }
}
