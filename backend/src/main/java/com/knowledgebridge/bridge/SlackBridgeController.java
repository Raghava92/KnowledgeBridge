package com.knowledgebridge.bridge;

import tools.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * The Slack slash command {@code /kb}. Slack signs each request; it is refused unless the signature over the raw body and
 * a fresh timestamp match KB_SLACK_SIGNING_SECRET (no secret means the endpoint is off). Slack waits three seconds, so the
 * command is acknowledged at once (only the asker sees it) and the answer is posted to the request's response_url, which
 * must be on a Slack host. {@code /kb link} returns a one-time code; questions from unlinked accounts are not answered.
 */
@RestController
public class SlackBridgeController {
  private static final Logger log = LoggerFactory.getLogger(SlackBridgeController.class);
  private static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
      .connectTimeout(Duration.ofSeconds(8)).build();

  private final BridgeLinks links;
  private final BridgeAnswers answers;
  private final ObjectMapper mapper;
  private final String secret;
  private final List<String> responseHosts;
  private final ExecutorService executor = Executors.newFixedThreadPool(2, runnable -> {
    Thread thread = new Thread(runnable, "slack-bridge");
    thread.setDaemon(true);
    return thread;
  });

  /** {@code responseHosts} are the hosts a response_url may point to (Slack's own by default). */
  public SlackBridgeController(BridgeLinks links, BridgeAnswers answers, ObjectMapper mapper,
      @Value("${KB_SLACK_SIGNING_SECRET:}") String secret,
      @Value("${kb.bridge.slack-response-hosts:hooks.slack.com}") List<String> responseHosts) {
    this.links = links;
    this.answers = answers;
    this.mapper = mapper;
    this.secret = secret;
    this.responseHosts = responseHosts.stream().map(String::strip).toList();
  }

  static Map<String, String> form(String body) {
    Map<String, String> out = new HashMap<>();
    for (String pair : body.split("&")) {
      int eq = pair.indexOf('=');
      if (eq <= 0) continue;
      out.put(URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8), URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8));
    }
    return out;
  }

  private static Map<String, String> reply(String text) {
    return Map.of("response_type", "ephemeral", "text", text);
  }

  @PostMapping(value = "/api/bridge/slack/command", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  ResponseEntity<Map<String, String>> command(@RequestBody byte[] body,
      @RequestHeader(value = "X-Slack-Request-Timestamp", required = false) String timestamp,
      @RequestHeader(value = "X-Slack-Signature", required = false) String signature) {
    if (secret.isBlank()) return ResponseEntity.notFound().build();
    if (!ChatSignatures.slack(secret, timestamp, signature, body, System.currentTimeMillis() / 1000)) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
    }
    Map<String, String> form = form(new String(body, StandardCharsets.UTF_8));
    String account = form.getOrDefault("team_id", "") + ":" + form.getOrDefault("user_id", "");
    if (account.length() < 3) return ResponseEntity.badRequest().build();
    String text = BridgeAnswers.clean(form.get("text"));
    String command = form.getOrDefault("command", "/kb");
    if (text.isEmpty() || text.equalsIgnoreCase("help")) return ResponseEntity.ok(reply(BridgeAnswers.help(command)));
    if (text.equalsIgnoreCase("link")) {
      String code = links.code("slack", account, form.get("user_name"));
      return ResponseEntity.ok(reply("Your link code is *" + code + "* (valid for " + BridgeLinks.CODE_MINUTES
          + " minutes). Open KnowledgeBridge > Plugins > Chat apps and enter it."));
    }
    if (text.equalsIgnoreCase("unlink")) {
      links.unlinkAccount("slack", account);
      return ResponseEntity.ok(reply("This Slack account is no longer linked to KnowledgeBridge."));
    }
    var person = links.person("slack", account);
    if (person.isEmpty()) return ResponseEntity.ok(reply("Link your account first: type " + command + " link."));
    String responseUrl = form.getOrDefault("response_url", "");
    if (!allowedResponseUrl(responseUrl)) return ResponseEntity.badRequest().build();
    executor.submit(() -> respond(responseUrl, answer(person.get(), text)));
    return ResponseEntity.ok(reply("Searching KnowledgeBridge for: " + text));
  }

  private String answer(com.knowledgebridge.auth.KbPrincipal person, String text) {
    try {
      return answers.answer(person, "slack", text, true);
    } catch (RuntimeException e) {
      log.warn("Slack answer failed: {}", e.getClass().getSimpleName());
      return "KnowledgeBridge could not answer right now. Try again in a moment.";
    }
  }

  boolean allowedResponseUrl(String url) {
    try {
      URI uri = URI.create(url);
      boolean local = "http".equals(uri.getScheme()) && "localhost".equals(uri.getHost()) && responseHosts.contains("localhost");
      return ("https".equals(uri.getScheme()) || local) && uri.getHost() != null && responseHosts.contains(uri.getHost());
    } catch (IllegalArgumentException e) {
      return false;
    }
  }

  private void respond(String responseUrl, String text) {
    try {
      HttpRequest request = HttpRequest.newBuilder(URI.create(responseUrl)).timeout(Duration.ofSeconds(15))
          .header("Content-Type", "application/json")
          .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(Map.of("response_type", "ephemeral", "text", text))))
          .build();
      HttpResponse<Void> response = HTTP.send(request, HttpResponse.BodyHandlers.discarding());
      if (response.statusCode() >= 300) log.warn("Slack response_url answered {}", response.statusCode());
    } catch (java.io.IOException e) {
      log.warn("Slack response_url failed: {}", e.getClass().getSimpleName());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }
}
