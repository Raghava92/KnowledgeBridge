package com.knowledgebridge.sdk;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class KnowledgeBridgeTest {
  private HttpServer server;
  private final AtomicReference<String> seen = new AtomicReference<>();

  /** Starts a local server that answers every call with {@code status} and {@code body}, recording the request. */
  private String serve(int status, String body, String retryAfter) throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", exchange -> {
      String sent = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
      seen.set(exchange.getRequestMethod() + " " + exchange.getRequestURI() + " "
          + exchange.getRequestHeaders().getFirst("Authorization") + " " + sent);
      if (retryAfter != null) exchange.getResponseHeaders().add("Retry-After", retryAfter);
      byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
      exchange.getResponseHeaders().add("Content-Type", "application/json");
      exchange.sendResponseHeaders(status, bytes.length);
      exchange.getResponseBody().write(bytes);
      exchange.close();
    });
    server.start();
    return "http://127.0.0.1:" + server.getAddress().getPort();
  }

  @AfterEach
  void stop() {
    if (server != null) server.stop(0);
  }

  @Test
  void askSendsTheQuestionWithTheTokenAndReadsCitations() throws IOException {
    String base = serve(200, "{\"kind\":\"answer\",\"answer\":\"25 days\",\"citations\":[{\"itemId\":\"a1\",\"title\":\"Leave\","
        + "\"quote\":\"25 days\",\"locator\":null}]}", null);
    KnowledgeBridge.Answer answer = new KnowledgeBridge(base, "kbp_test").ask("How much leave?");
    assertEquals("POST /api/v1/ask Bearer kbp_test {\"question\":\"How much leave?\"}", seen.get());
    assertEquals("answer", answer.kind());
    assertEquals("a1", answer.citations().get(0).itemId());
    assertNull(answer.citations().get(0).locator());
  }

  @Test
  void searchClampsTheLimitAndEncodesTheQuery() throws IOException {
    String base = serve(200, "{\"results\":[{\"id\":\"b2\",\"title\":\"Brief\",\"passages\":[\"p\"]}]}", null);
    var hits = new KnowledgeBridge(base, "kbp_test").search("support portal", 50);
    assertEquals("GET /api/v1/search?q=support+portal&limit=10 Bearer kbp_test ", seen.get());
    assertEquals("Brief", hits.get(0).title());
  }

  @Test
  void rateLimitReportsCodeAndRetryAfter() throws IOException {
    String base = serve(429, "{\"error\":\"rate-limited\"}", "30");
    var refused = assertThrows(KnowledgeBridgeException.class, () -> new KnowledgeBridge(base, "kbp_test").me());
    assertEquals(429, refused.status());
    assertEquals("rate-limited", refused.code());
    assertEquals(30, refused.retryAfter());
  }

  @Test
  void settingsAreCheckedBeforeAnyCall() {
    assertThrows(IllegalArgumentException.class, () -> new KnowledgeBridge("", "t"));
    assertThrows(IllegalArgumentException.class, () -> new KnowledgeBridge("ftp://x", "t"));
    assertThrows(IllegalArgumentException.class, () -> new KnowledgeBridge("https://x", " "));
    KnowledgeBridge kb = new KnowledgeBridge("https://x/", "secret");
    assertFalse(kb.toString().contains("secret"));
    assertThrows(IllegalArgumentException.class, () -> kb.item("../admin"));
  }
}
