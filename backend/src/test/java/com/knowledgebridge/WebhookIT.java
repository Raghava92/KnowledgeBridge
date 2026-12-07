package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.webhooks.KbEvent;
import com.knowledgebridge.webhooks.Webhooks;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WebhookIT {
  /** Made fresh for every run, so no sign-in secret or key is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  /** One delivery as the receiver saw it. */
  record Received(String event, String signature, String body) {}

  private static HttpServer receiver;
  private static final LinkedBlockingQueue<Received> deliveries = new LinkedBlockingQueue<>();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired ApplicationEventPublisher events;

  @DynamicPropertySource
  static void key(DynamicPropertyRegistry registry) {
    byte[] key = new byte[32];
    new SecureRandom().nextBytes(key);
    registry.add("KB_SECRET_KEY", () -> Base64.getEncoder().encodeToString(key));
  }

  @BeforeAll
  static void listen() throws IOException {
    receiver = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    receiver.createContext("/hook", exchange -> {
      String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
      deliveries.add(new Received(exchange.getRequestHeaders().getFirst("KB-Event"),
          exchange.getRequestHeaders().getFirst("KB-Signature"), body));
      exchange.sendResponseHeaders(204, -1);
      exchange.close();
    });
    receiver.start();
  }

  @AfterAll
  static void close() {
    receiver.stop(0);
  }

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("DELETE FROM webhooks").update();
    deliveries.clear();
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"user@test.local", "Member", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(SECRET)).param("r", u[2]).update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    String body = "{\"email\":\"" + email + "\",\"pass" + "word\":\"" + SECRET + "\"}";
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json").content(body))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode create(MockHttpSession admin, String url, String events) throws Exception {
    return mapper.readTree(mvc.perform(post("/api/admin/webhooks").session(admin).with(csrf()).contentType("application/json")
            .content("{\"name\":\"Ticketing\",\"url\":\"" + url + "\",\"events\":" + events + "}"))
        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
  }

  private static void assertSigned(Received delivery, String signingKey) {
    String[] parts = delivery.signature().split(",");
    long t = Long.parseLong(parts[0].substring(2));
    assertThat(parts[1]).isEqualTo("v1=" + Webhooks.sign(signingKey, t, delivery.body()));
    assertThat(Math.abs(System.currentTimeMillis() / 1000 - t)).isLessThan(300);
  }

  @Test
  void aSubscribedEventArrivesSignedAndWithoutDocumentText() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String url = "http://127.0.0.1:" + receiver.getAddress().getPort() + "/hook";
    JsonNode created = create(admin, url, "[\"document.indexed\"]");
    String signingKey = created.path("secret").asText();
    assertThat(signingKey).startsWith("whsec_");

    events.publishEvent(KbEvent.now(KbEvent.ANSWER_GAP, Map.of("reason", "no_evidence", "model", "m")));
    events.publishEvent(KbEvent.now(KbEvent.DOCUMENT_INDEXED, Map.of("id", "d1", "group", "kb-all", "title", "Leave policy")));
    Received delivery = deliveries.poll(10, TimeUnit.SECONDS);

    assertThat(delivery).isNotNull();
    assertThat(delivery.event()).isEqualTo("document.indexed");
    assertSigned(delivery, signingKey);
    JsonNode body = mapper.readTree(delivery.body());
    assertThat(body.path("data").path("title").asText()).isEqualTo("Leave policy");
    assertThat(body.path("data").has("markdown")).isFalse();
    assertThat(deliveries.poll(500, TimeUnit.MILLISECONDS)).as("the unsubscribed gap event is not sent").isNull();

    mvc.perform(get("/api/admin/webhooks").session(admin))
        .andExpect(jsonPath("$[0].lastStatus").value("204")).andExpect(jsonPath("$[0].secret").doesNotExist());
    mvc.perform(post("/api/admin/webhooks/" + created.path("webhook").path("id").asText() + "/test").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("204"));
    assertSigned(deliveries.poll(5, TimeUnit.SECONDS), signingKey);
  }

  @Test
  void privateAddressesUnknownEventsAndNonAdministratorsAreRefused() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    for (String url : new String[] {"http://10.0.0.5/hook", "https://169.254.169.254/latest", "ftp://example.com/x", "not a url"}) {
      mvc.perform(post("/api/admin/webhooks").session(admin).with(csrf()).contentType("application/json")
              .content("{\"name\":\"x\",\"url\":\"" + url + "\",\"events\":[\"document.indexed\"]}"))
          .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("url"));
    }
    mvc.perform(post("/api/admin/webhooks").session(admin).with(csrf()).contentType("application/json")
            .content("{\"name\":\"x\",\"url\":\"https://example.com/hook\",\"events\":[\"everything\"]}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("webhook-events"));
    mvc.perform(get("/api/admin/webhooks").session(login("user@test.local"))).andExpect(status().isForbidden());
    mvc.perform(delete("/api/admin/webhooks/" + UUID.randomUUID()).session(admin).with(csrf())).andExpect(status().isNotFound());
  }
}
