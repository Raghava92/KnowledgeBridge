package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.bridge.NotificationMirror;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.integrations.GmailFetcher;
import com.knowledgebridge.integrations.OutlookFetcher;
import com.knowledgebridge.integrations.SourceFetcher.Item;
import com.knowledgebridge.integrations.TeamsFetcher;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.query.AnswerService;
import com.knowledgebridge.query.QueryController;
import com.knowledgebridge.secret.SecretCipher;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Slack and Teams bridges, notification mirroring, the Teams meetings source and the mail plugins, against a fake server. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=", "KB_PUBLIC_URL=http://localhost:5173",
    "KB_SLACK_SIGNING_SECRET=test-signing-value", "KB_TEAMS_WEBHOOK_SECRET=dGVhbXMtd2ViaG9vay10ZXN0LXZhbHVl",
    "KB_SLACK_BOT_TOKEN=test-bot-value", "kb.bridge.slack-response-hosts=localhost"})
class BridgeIT {
  private static final String PASSWORD = UUID.randomUUID().toString();
  private static final String TEAMS_KEY = "dGVhbXMtd2ViaG9vay10ZXN0LXZhbHVl";
  private static HttpServer server;
  private static final Map<String, String> received = new ConcurrentHashMap<>();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @Autowired ObjectMapper mapper;
  @Autowired KnowledgeRepository documents;
  @Autowired NotificationMirror mirror;
  @Autowired SecretCipher cipher;
  @Autowired TeamsFetcher teams;
  @Autowired GmailFetcher gmail;
  @Autowired OutlookFetcher outlook;
  @MockitoBean GbrainIndex index;
  @MockitoBean AnswerService answers;

  @BeforeAll
  static void start() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", BridgeIT::handle);
    server.start();
  }

  @AfterAll
  static void stop() {
    server.stop(0);
  }

  @DynamicPropertySource
  static void urls(DynamicPropertyRegistry registry) {
    String base = "http://localhost:" + server.getAddress().getPort();
    registry.add("kb.slack.api-base", () -> base + "/slack");
    registry.add("kb.microsoft.graph-base", () -> base + "/graph");
    registry.add("kb.gmail.api-base", () -> base + "/gm");
  }

  private static String base() {
    return "http://localhost:" + server.getAddress().getPort();
  }

  private static void send(HttpExchange exchange, int status, String body) throws IOException {
    byte[] data = body.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().add("Content-Type", body.startsWith("WEBVTT") ? "text/vtt" : "application/json");
    exchange.sendResponseHeaders(status, data.length);
    exchange.getResponseBody().write(data);
    exchange.close();
  }

  private static String b64(String text) {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(text.getBytes(StandardCharsets.UTF_8));
  }

  private static void handle(HttpExchange exchange) throws IOException {
    String path = exchange.getRequestURI().getPath();
    String query = exchange.getRequestURI().getRawQuery() == null ? "" : java.net.URLDecoder.decode(exchange.getRequestURI().getRawQuery(), StandardCharsets.UTF_8);
    String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    switch (path) {
      case "/respond" -> { received.put("respond", body); send(exchange, 200, ""); }
      case "/slack/chat.postMessage" -> {
        received.put("slack", body);
        received.put("slack-auth", exchange.getRequestHeaders().getFirst("Authorization"));
        send(exchange, 200, "{\"ok\":true}");
      }
      case "/workflow" -> { received.put("workflow", body); send(exchange, 202, ""); }
      case "/graph/me" -> send(exchange, 200, "{\"id\":\"u1\"}");
      case "/graph/me/calendarView" -> send(exchange, 200, "{\"value\":[{\"subject\":\"Q3 planning\",\"isOnlineMeeting\":true,"
          + "\"onlineMeeting\":{\"joinUrl\":\"https://teams.microsoft.com/l/meetup-join/abc\"}},{\"subject\":\"Lunch\",\"isOnlineMeeting\":false}]}");
      case "/graph/me/onlineMeetings" -> send(exchange, 200, query.contains("meetup-join/abc") ? "{\"value\":[{\"id\":\"m1\"}]}" : "{\"value\":[]}");
      case "/graph/me/onlineMeetings/m1/transcripts" -> send(exchange, 200, "{\"value\":[{\"id\":\"t1\"}]}");
      case "/graph/me/onlineMeetings/m1/transcripts/t1/content" ->
          send(exchange, 200, "WEBVTT\n\n00:00:05.000 --> 00:00:08.000\n<v Ana Ruiz>We ship on Friday.</v>\n");
      case "/graph/copilot/users/u1/onlineMeetings/m1/aiInsights" -> send(exchange, 200, "{\"value\":[{\"id\":\"i1\"}]}");
      case "/graph/copilot/users/u1/onlineMeetings/m1/aiInsights/i1" -> send(exchange, 200, "{\"meetingNotes\":[{\"title\":\"Release\","
          + "\"text\":\"The team agreed to ship on Friday.\",\"subpoints\":[{\"title\":\"Risk\",\"text\":\"Migration freeze.\"}]}],"
          + "\"actionItems\":[{\"title\":\"Announce freeze\",\"text\":\"Post in #eng\",\"ownerDisplayName\":\"Tom Lee\"}]}");
      case "/graph/me/drive/root:/Policies:/children" -> send(exchange, 200, "{\"value\":["
          + "{\"id\":\"f1\",\"name\":\"Leave.md\",\"size\":21,\"file\":{},\"eTag\":\"e1\",\"parentReference\":{\"driveId\":\"d1\"}},"
          + "{\"id\":\"dir1\",\"name\":\"Old\",\"folder\":{},\"parentReference\":{\"driveId\":\"d1\"}},"
          + "{\"id\":\"p1\",\"name\":\"photo.png\",\"size\":5,\"file\":{},\"parentReference\":{\"driveId\":\"d1\"}}]}");
      case "/graph/drives/d1/items/dir1/children" -> send(exchange, 200, "{\"value\":[{\"id\":\"f2\",\"name\":\"Old.txt\","
          + "\"size\":4,\"file\":{},\"eTag\":\"e2\",\"parentReference\":{\"driveId\":\"d1\"}}]}");
      case "/graph/drives/d1/items/f1/content" -> send(exchange, 200, "Twenty days of leave.");
      case "/graph/drives/d1/items/f2/content" -> send(exchange, 200, "old!");
      case "/graph/me/mailFolders/inbox/messages" -> send(exchange, 200, "{\"value\":[{\"id\":\"msg1\",\"subject\":\"Invoice 42\","
          + "\"from\":{\"emailAddress\":{\"name\":\"Ana\",\"address\":\"ana@example.com\"}},\"receivedDateTime\":\"2026-11-14T10:00:00Z\",\"changeKey\":\"ck1\"}]}");
      case "/graph/me/messages/msg1" -> {
        received.put("prefer", String.valueOf(exchange.getRequestHeaders().getFirst("Prefer")));
        send(exchange, 200, "{\"body\":{\"contentType\":\"text\",\"content\":\"Please pay invoice 42 by Monday.\"}}");
      }
      case "/gm/gmail/v1/users/me/messages" -> send(exchange, 200, "{\"messages\":[{\"id\":\"g1\"}]}");
      case "/gm/gmail/v1/users/me/messages/g1" -> send(exchange, 200, query.contains("format=metadata")
          ? "{\"payload\":{\"headers\":[{\"name\":\"Subject\",\"value\":\"Offsite\"},{\"name\":\"From\",\"value\":\"Bo <bo@example.com>\"},"
            + "{\"name\":\"Date\",\"value\":\"Fri, 13 Nov 2026\"}]}}"
          : "{\"payload\":{\"mimeType\":\"multipart/alternative\",\"parts\":[{\"mimeType\":\"text/html\",\"filename\":\"\",\"body\":{\"data\":\""
            + b64("<p>HTML only</p>") + "\"}},{\"mimeType\":\"text/plain\",\"filename\":\"\",\"body\":{\"data\":\"" + b64("The offsite is in Lisbon.")
            + "\"}}]}}");
      case "/rest/articles" -> send(exchange, 200, query.contains("page=2")
          ? "{\"data\":[{\"id\":7,\"title\":\"VPN\",\"body\":\"<p>Use the <b>VPN</b> app.</p>\",\"updated_at\":\"v2\"}],\"links\":{}}"
          : "{\"data\":[{\"id\":5,\"title\":\"Wifi\",\"body\":\"Password is on the fridge.\",\"updated_at\":\"v1\"}],\"links\":{\"next\":\"/rest/articles?page=2\"}}");
      case "/hf/api/daily_papers" -> send(exchange, 200, "[{\"paper\":{\"id\":\"2612.03183\",\"title\":\"Critical Sequence Length\","
          + "\"summary\":\"Document structure bounds gradient-noise reduction.\",\"publishedAt\":\"2026-12-02T00:00:00.000Z\"}},"
          + "{\"paper\":{\"id\":\"2612.00001\",\"title\":\"No abstract\",\"summary\":\"\"}}]");
      case "/kaggle/api/v1/datasets/list" -> send(exchange, 200, "[{\"id\":13241279,\"ref\":\"drdanguo/quantfeatures\","
          + "\"title\":\"QuantFeatures\",\"subtitle\":\"10-minute market features, updated every 10 minutes\",\"description\":\"\","
          + "\"lastUpdated\":\"2026-12-03T21:53:37.76Z\"}]");
      case "/mcpx" -> mcp(exchange, body);
      default -> send(exchange, 404, "{}");
    }
  }

  private static void mcp(HttpExchange exchange, String body) throws IOException {
    received.merge("mcp", body + "\n", String::concat);
    String auth = String.valueOf(exchange.getRequestHeaders().getFirst("Authorization"));
    received.merge("mcp-auth", auth + "\n", String::concat);
    if (auth.endsWith("refused-value")) { send(exchange, 401, "{}"); return; }
    if (body.contains("notifications/initialized")) { send(exchange, 202, ""); return; }
    String id = body.replaceAll("(?s)^\\{\"jsonrpc\":\"2.0\",\"id\":(\\d+).*", "$1"); // the request id, not an argument named id
    String result;
    if (body.contains("\"initialize\"")) {
      exchange.getResponseHeaders().add("Mcp-Session-Id", "s-1");
      result = "{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{\"tools\":{}},\"serverInfo\":{\"name\":\"tickets\",\"version\":\"1\"}}";
    } else if (body.contains("tools/list")) {
      result = "{\"tools\":[{\"name\":\"lookup\",\"description\":\"Find a ticket\",\"inputSchema\":{\"type\":\"object\"},\"annotations\":{\"readOnlyHint\":true}},"
          + "{\"name\":\"create_ticket\",\"description\":\"Open a ticket\",\"inputSchema\":{\"type\":\"object\"}},"
          + "{\"name\":\"delete_all\",\"description\":\"Not allowed\",\"inputSchema\":{\"type\":\"object\"}},"
          + "{\"name\":\"search_tickets\",\"description\":\"Search tickets\",\"annotations\":{\"readOnlyHint\":true},"
          + "\"inputSchema\":{\"type\":\"object\",\"properties\":{\"query\":{\"type\":\"string\"}},\"required\":[\"query\"]}}]}";
    } else if (body.contains("search_tickets")) {
      result = "{\"content\":[{\"type\":\"text\",\"text\":\"ticket 4: VPN down\"}],\"isError\":false}";
    } else {
      result = "{\"content\":[{\"type\":\"text\",\"text\":\"ok " + (body.contains("create_ticket") ? "created" : "found") + "\"}],\"isError\":false}";
    }
    String reply = "{\"jsonrpc\":\"2.0\",\"id\":" + id + ",\"result\":" + result + "}";
    exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
    byte[] data = ("event: message\ndata: " + reply + "\n\n").getBytes(StandardCharsets.UTF_8);
    exchange.sendResponseHeaders(200, data.length);
    exchange.getResponseBody().write(data);
    exchange.close();
  }

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    received.clear();
    for (String email : List.of("ana@test.local", "bo@test.local", "admin@test.local", "admin2@test.local")) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :u, :p, :r)")
          .param("u", email).param("p", encoder.encode(PASSWORD)).param("r", email.startsWith("admin") ? "ADMIN" : "USER").update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private static String hex(byte[] data) {
    return java.util.HexFormat.of().formatHex(data);
  }

  private static byte[] hmac(byte[] key, byte[] data) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(key, "HmacSHA256"));
    return mac.doFinal(data);
  }

  private JsonNode slack(String text, long timestamp, boolean goodSignature, int expected) throws Exception {
    String body = "team_id=T1&user_id=U9&user_name=ana&command=%2Fkb&text=" + java.net.URLEncoder.encode(text, StandardCharsets.UTF_8)
        + "&response_url=" + java.net.URLEncoder.encode(base() + "/respond", StandardCharsets.UTF_8);
    String signature = "v0=" + hex(hmac("test-signing-value".getBytes(StandardCharsets.UTF_8),
        ("v0:" + timestamp + ":" + body).getBytes(StandardCharsets.UTF_8)));
    var result = mvc.perform(post("/api/bridge/slack/command").contentType("application/x-www-form-urlencoded").content(body)
        .header("X-Slack-Request-Timestamp", Long.toString(timestamp)).header("X-Slack-Signature", goodSignature ? signature : "v0=00"))
        .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
    return result.isEmpty() ? null : mapper.readTree(result);
  }

  private String code(JsonNode reply) {
    var matcher = java.util.regex.Pattern.compile("([A-Z2-9]{4}-[A-Z2-9]{4})").matcher(reply.path("text").asText());
    assertThat(matcher.find()).isTrue();
    return matcher.group(1);
  }

  @Test
  void slackAsksAsTheLinkedPersonAndRefusesForgeries() throws Exception {
    long now = System.currentTimeMillis() / 1000;
    slack("hello", now, false, 401);
    slack("hello", now - 600, true, 401);
    assertThat(slack("what is our refund policy", now, true, 200).path("text").asText()).contains("Link your account first");

    String code = code(slack("link", now, true, 200));
    MockHttpSession ana = login("ana@test.local");
    mvc.perform(post("/api/me/bridge/link").session(ana).with(csrf()).contentType("application/json").content("{\"code\":\"" + code + "\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.links[0].provider").value("slack")).andExpect(jsonPath("$.slackEnabled").value(true));
    mvc.perform(post("/api/me/bridge/link").session(login("bo@test.local")).with(csrf()).contentType("application/json")
        .content("{\"code\":\"" + code + "\"}")).andExpect(status().isBadRequest());

    long anaId = users.findByEmail("ana@test.local").orElseThrow().id();
    when(answers.answer(argThat(p -> p != null && p.id() == anaId), anyString(), anyString(), isNull())).thenReturn(new AnswerService.Outcome(
        new QueryController.Result("answer", null, "Refunds take five days.", null, List.of(),
            List.of(new QueryController.SourceView("11111111-1111-1111-1111-111111111111", "Refund policy", "note", "ana", "2026-11-01", 1, "")), null), 0, 0));
    assertThat(slack("what is our refund policy", now, true, 200).path("text").asText()).contains("Searching");
    await().atMost(Duration.ofSeconds(10)).until(() -> received.containsKey("respond"));
    assertThat(received.get("respond")).contains("Refunds take five days.").contains("http://localhost:5173/sources/11111111-1111-1111-1111-111111111111|Refund policy");
    verify(answers).answer(argThat(p -> p.id() == anaId), eq("what is our refund policy"), anyString(), isNull());

    slack("unlink", now, true, 200);
    assertThat(slack("again", now, true, 200).path("text").asText()).contains("Link your account first");
  }

  private JsonNode teamsCall(String text, String aad, boolean goodSignature, int expected) throws Exception {
    String body = mapper.writeValueAsString(Map.of("type", "message", "text", "<at>KnowledgeBridge</at> " + text,
        "from", Map.of("id", "29:x", "name", "Bo", "aadObjectId", aad)));
    String auth = "HMAC " + Base64.getEncoder().encodeToString(hmac(Base64.getDecoder().decode(TEAMS_KEY), body.getBytes(StandardCharsets.UTF_8)));
    String reply = mvc.perform(post("/api/bridge/teams/message").contentType("application/json").content(body)
        .header("Authorization", goodSignature ? auth : "HMAC AAAA")).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
    return reply.isEmpty() ? null : mapper.readTree(reply);
  }

  @Test
  void teamsAnswersWithPassagesFromTheLinkedPersonsGroupsOnly() throws Exception {
    teamsCall("hello", "aad-bo", false, 401);
    String code = code(teamsCall("link", "aad-bo", true, 200));
    MockHttpSession bo = login("bo@test.local");
    mvc.perform(post("/api/me/bridge/link").session(bo).with(csrf()).contentType("application/json").content("{\"code\":\"" + code + "\"}"))
        .andExpect(status().isOk());
    long boId = users.findByEmail("bo@test.local").orElseThrow().id();
    UUID visible = documents.insert("kb-all", "Holiday policy", null, "note", null, false, "Twenty days of leave.", boId, null);
    UUID secret = documents.insert("kb-eng", "Engineering salaries", null, "note", null, false, "Secret numbers.", boId, null);
    documents.setStatus(visible, "completed", null);
    documents.setStatus(secret, "completed", null);
    when(index.query(eq("kb-all"), anyString(), anyInt())).thenReturn(List.of(new Passage("kb-all", GbrainIndex.slug(visible.toString()), 1, "Twenty days of leave.", 0.9)));
    when(index.query(eq("kb-eng"), anyString(), anyInt())).thenReturn(List.of(new Passage("kb-eng", GbrainIndex.slug(secret.toString()), 1, "Secret numbers.", 0.95)));
    String text = teamsCall("how much leave do I get", "aad-bo", true, 200).path("text").asText();
    assertThat(text).contains("Holiday policy").contains("Twenty days of leave.").doesNotContain("Secret numbers").doesNotContain("salaries");
    assertThat(teamsCall("anything", "aad-stranger", true, 200).path("text").asText()).contains("Link your account first");
  }

  @Test
  void notificationsAreMirroredOnceToSlackAndTeams() throws Exception {
    long now = System.currentTimeMillis() / 1000;
    String code = code(slack("link", now, true, 200));
    MockHttpSession ana = login("ana@test.local");
    mvc.perform(post("/api/me/bridge/link").session(ana).with(csrf()).contentType("application/json").content("{\"code\":\"" + code + "\"}"))
        .andExpect(status().isOk());
    mvc.perform(put("/api/me/bridge/settings").session(ana).with(csrf()).contentType("application/json")
        .content("{\"teamsWorkflowUrl\":\"https://evil.example.com/hook\"}")).andExpect(status().isBadRequest());
    assertThat(jdbc.sql("SELECT count(*) FROM bridge_settings").query(Long.class).single()).isZero();
    long anaId = users.findByEmail("ana@test.local").orElseThrow().id();
    jdbc.sql("INSERT INTO bridge_settings(user_id, teams_workflow_url) VALUES (:u, :x) ON CONFLICT (user_id) DO UPDATE SET teams_workflow_url = EXCLUDED.teams_workflow_url").param("u", anaId)
        .param("x", cipher.encrypt(base() + "/workflow", "teams-workflow-" + anaId)).update();
    jdbc.sql("INSERT INTO notifications(id, user_id, kind, title, body) VALUES (:i, :u, 'reminder', 'Send the Q3 report', 'Due at 5 pm')")
        .param("i", UUID.randomUUID()).param("u", anaId).update();

    mirror.run();
    assertThat(received.get("slack")).contains("\"channel\":\"U9\"").contains("Send the Q3 report").contains("Due at 5 pm");
    assertThat(received.get("slack-auth")).isEqualTo("Bearer test-bot-value");
    assertThat(received.get("workflow")).contains("application/vnd.microsoft.card.adaptive").contains("Send the Q3 report");
    received.clear();
    mirror.run();
    assertThat(received).doesNotContainKeys("slack", "workflow");
    assertThat(jdbc.sql("SELECT count(*) FROM bridge_deliveries WHERE status = 'sent'").query(Long.class).single()).isEqualTo(2);
    mvc.perform(get("/api/me/bridge").session(ana)).andExpect(jsonPath("$.settings.teamsWorkflow").value(true))
        .andExpect(jsonPath("$.slackMirror").value(true));
  }

  @Test
  void teamsMeetingsCarryTheCopilotSummaryAndTheTranscript() {
    List<Item> items = teams.list("token", "meetings");
    assertThat(items).hasSize(1);
    Item meeting = items.get(0);
    assertThat(meeting.title()).isEqualTo("Q3 planning");
    String text = meeting.text().get();
    assertThat(text).startsWith("## Meeting summary (Teams Copilot)").contains("The team agreed to ship on Friday.")
        .contains("- **Risk** Migration freeze.").contains("- Announce freeze (Tom Lee): Post in #eng")
        .contains("## Transcript").contains("[00:00:05] **Ana Ruiz:** We ship on Friday.");
    assertThat(teams.validSource("meetings")).isTrue();
  }

  @Test
  void mailPluginsTurnMessagesIntoItems() {
    List<Item> mail = outlook.list("token", "inbox");
    assertThat(mail).hasSize(1);
    assertThat(mail.get(0).title()).isEqualTo("Invoice 42");
    assertThat(mail.get(0).version()).isEqualTo("ck1");
    assertThat(mail.get(0).text().get()).contains("**From:** Ana <ana@example.com>").contains("Please pay invoice 42 by Monday.");
    assertThat(received.get("prefer")).isEqualTo("outlook.body-content-type=\"text\"");

    List<Item> gm = gmail.list("token", "label:INBOX newer_than:30d");
    assertThat(gm).hasSize(1);
    assertThat(gm.get(0).title()).isEqualTo("Offsite");
    assertThat(gm.get(0).text().get()).contains("**From:** Bo <bo@example.com>").contains("The offsite is in Lisbon.").doesNotContain("HTML only");
    assertThat(gmail.validSource("bad\nquery")).isFalse();
    assertThat(outlook.validSource("../x")).isFalse();
  }

  @Autowired com.knowledgebridge.integrations.OneDriveFetcher onedrive;

  @Test
  void oneDriveFoldersBecomeItems() {
    List<Item> files = onedrive.list("token", "/Policies/");
    assertThat(files).extracting(Item::title).containsExactly("Leave.md", "Old.txt");
    assertThat(files.get(0).version()).isEqualTo("e1");
    assertThat(files.get(0).text().get()).isEqualTo("Twenty days of leave.");
    assertThat(files.get(1).text().get()).isEqualTo("old!");
    assertThat(onedrive.validSource("Documents/../secret")).isFalse();
    assertThat(onedrive.validSource("site:contoso.sharepoint.com:/sites/HR")).isTrue();
    assertThat(onedrive.validSource("root")).isTrue();
  }

  @Autowired com.knowledgebridge.integrations.RestConnectors rest;
  @Autowired com.knowledgebridge.integrations.RestFetcher restFetcher;
  @Autowired com.knowledgebridge.mcp.McpServers mcpServers;

  @Test
  void restConnectorFollowsPagesOnTheSameHostAndReadsHtml() {
    var admin = users.findByEmail("admin@test.local").orElseThrow();
    rest.save(admin, new com.knowledgebridge.integrations.RestConnectors.Config("helpdesk", base() + "/rest/articles", "/data", "id", "title",
        "body", "updated_at", "/links/next", "X-Api-Key", false), "test-api-value");
    assertThat(rest.list()).singleElement().satisfies(c -> assertThat(c.hasSecret()).isTrue());
    List<Item> items = restFetcher.list("", "helpdesk");
    assertThat(items).extracting(Item::title).containsExactly("Wifi", "VPN");
    assertThat(items.get(1).text().get()).contains("Use the VPN app.").doesNotContain("<p>");
    org.assertj.core.api.Assertions.assertThatThrownBy(() -> rest.save(admin, new com.knowledgebridge.integrations.RestConnectors.Config(
        "bad", "http://10.0.0.5/x", "", "id", "title", "body", "v", "", "Authorization", false), null)).isInstanceOf(IllegalArgumentException.class);
  }

  /**
   * The Hugging Face papers and Kaggle datasets presets (frontend/src/domain/pluginPresets.ts): a JSON array at the top
   * level, fields read by JSON Pointer or by key, and items without text skipped.
   */
  @Test
  void restConnectorReadsHuggingFaceAndKagglePresetShapes() {
    var admin = users.findByEmail("admin@test.local").orElseThrow();
    rest.save(admin, new com.knowledgebridge.integrations.RestConnectors.Config("hf-papers", base() + "/hf/api/daily_papers?limit=100",
        "", "/paper/id", "/paper/title", "/paper/summary", "/paper/publishedAt", "", "Authorization", false), null);
    List<Item> papers = restFetcher.list("", "hf-papers");
    assertThat(papers).singleElement().satisfies(paper -> {
      assertThat(paper.title()).isEqualTo("Critical Sequence Length");
      assertThat(paper.text().get()).isEqualTo("Document structure bounds gradient-noise reduction.");
    });
    rest.save(admin, new com.knowledgebridge.integrations.RestConnectors.Config("kaggle-finance",
        base() + "/kaggle/api/v1/datasets/list?search=finance&sortBy=updated", "", "ref", "title", "subtitle", "lastUpdated", "",
        "Authorization", false), null);
    assertThat(restFetcher.list("", "kaggle-finance")).singleElement()
        .satisfies(dataset -> assertThat(dataset.title()).isEqualTo("QuantFeatures"));
  }

  @Test
  void mcpClientRunsReadOnlyToolsAndQueuesTheRestForApproval() {
    var admin = users.findByEmail("admin@test.local").orElseThrow();
    var other = users.findByEmail("admin2@test.local").orElseThrow();
    var ana = users.findByEmail("ana@test.local").orElseThrow();
    mcpServers.save(admin, "tickets", base() + "/mcpx", "test-mcp-value", List.of("kb-all"), List.of("lookup", "create_ticket"), true);
    assertThat(mcpServers.test(admin, "tickets")).extracting(com.knowledgebridge.mcp.McpServers.Tool::name)
        .containsExactly("lookup", "create_ticket", "delete_all", "search_tickets");
    assertThat(received.get("mcp")).contains("\"protocolVersion\":\"2025-06-18\"");
    assertThat(mcpServers.toolsFor(ana)).extracting(com.knowledgebridge.mcp.McpServers.Tool::name).containsExactly("lookup", "create_ticket");

    var read = mcpServers.call(ana, "tickets", "lookup", mapper.createObjectNode().put("id", 4));
    assertThat(read.status()).isEqualTo("done");
    assertThat(read.result().toString()).contains("ok found");
    org.assertj.core.api.Assertions.assertThatThrownBy(() -> mcpServers.call(ana, "tickets", "delete_all", null))
        .hasMessageContaining("tool-not-allowed");

    var write = mcpServers.call(ana, "tickets", "create_ticket", mapper.createObjectNode().put("title", "VPN down"));
    assertThat(write.status()).isEqualTo("pending");
    assertThat(received.get("mcp")).doesNotContain("create_ticket\",\"arguments");
    var done = mcpServers.decide(other, UUID.fromString(write.id()), true);
    assertThat(done.status()).isEqualTo("done");
    assertThat(done.result().toString()).contains("ok created");
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action LIKE 'mcp.call%'").query(Long.class).single()).isGreaterThanOrEqualTo(3);
  }

  @Test
  void aPersonLinksTheirOwnAccountAndItsSearchToolAnswersTaggedQuestions() {
    var admin = users.findByEmail("admin@test.local").orElseThrow();
    var ana = users.findByEmail("ana@test.local").orElseThrow();
    mcpServers.save(admin, "tickets", base() + "/mcpx", "test-mcp-value", List.of("kb-all"), List.of("lookup", "search_tickets"), true);
    org.assertj.core.api.Assertions.assertThatThrownBy(() -> mcpServers.linkAccount(ana, "tickets", "refused-value"))
        .hasMessageContaining("unauthorized");
    assertThat(mcpServers.accountLinked(ana.id(), "tickets")).isFalse();

    mcpServers.linkAccount(ana, "tickets", "ana-own-value");
    assertThat(mcpServers.accountLinked(ana.id(), "tickets")).isTrue();
    assertThat(jdbc.sql("SELECT count(*) FROM mcp_account_tokens WHERE encode(secret, 'escape') LIKE '%ana-own-value%'")
        .query(Long.class).single()).isZero();
    received.clear();
    assertThat(mcpServers.search(ana, "tickets", "VPN", 4)).extracting(com.knowledgebridge.mcp.McpServers.Found::text)
        .containsExactly("ticket 4: VPN down");
    assertThat(received.get("mcp")).contains("\"query\":\"VPN\"");
    assertThat(received.get("mcp-auth")).contains("Bearer ana-own-value").doesNotContain("test-mcp-value");

    mcpServers.unlinkAccount(ana, "tickets");
    assertThat(mcpServers.accountLinked(ana.id(), "tickets")).isFalse();
    received.clear();
    mcpServers.toolsFor(ana);
    assertThat(received.get("mcp-auth")).contains("Bearer test-mcp-value");
  }
}
