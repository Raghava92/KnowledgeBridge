package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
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

/** Slack, Confluence, Google Drive and Microsoft Teams against one fake server that plays all four providers. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=", "KB_PUBLIC_URL=http://localhost:5173",
    "KB_SLACK_CLIENT_ID=slack-client", "KB_SLACK_CLIENT_SECRET=slack-secret",
    "KB_ATLASSIAN_CLIENT_ID=atl-client", "KB_ATLASSIAN_CLIENT_SECRET=atl-secret",
    "KB_GOOGLE_CLIENT_ID=g-client", "KB_GOOGLE_CLIENT_SECRET=g-secret",
    "KB_MICROSOFT_CLIENT_ID=ms-client", "KB_MICROSOFT_CLIENT_SECRET=ms-secret"})
class OtherPluginsIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  private static HttpServer server;
  private static final List<String> bodyReads = Collections.synchronizedList(new ArrayList<>());
  private static final List<String> tokenCalls = Collections.synchronizedList(new ArrayList<>());
  private static final AtomicReference<String> atlassianToken = new AtomicReference<>("atl-access");

  @BeforeAll
  static void start() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", OtherPluginsIT::handle);
    server.start();
  }

  @AfterAll
  static void stop() {
    server.stop(0);
  }

  @DynamicPropertySource
  static void urls(DynamicPropertyRegistry registry) {
    String base = "http://127.0.0.1:" + server.getAddress().getPort();
    registry.add("kb.slack.web-base", () -> base + "/slack-web");
    registry.add("kb.slack.api-base", () -> base + "/slack-api");
    registry.add("kb.atlassian.auth-base", () -> base + "/atl-auth");
    registry.add("kb.atlassian.api-base", () -> base + "/atl-api");
    registry.add("kb.google.auth-base", () -> base + "/g-auth");
    registry.add("kb.google.token-base", () -> base + "/g-token");
    registry.add("kb.google.api-base", () -> base + "/g-api");
    registry.add("kb.microsoft.login-base", () -> base + "/ms-login");
    registry.add("kb.microsoft.graph-base", () -> base + "/ms-graph");
  }

  private static void reply(HttpExchange exchange, int status, String body) throws IOException {
    byte[] data = body.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().add("Content-Type", "application/json");
    exchange.sendResponseHeaders(status, data.length);
    exchange.getResponseBody().write(data);
    exchange.close();
  }

  private static String bearer(HttpExchange exchange) {
    String auth = exchange.getRequestHeaders().getFirst("Authorization");
    return auth == null ? "" : auth.replace("Bearer ", "");
  }

  private static void handle(HttpExchange exchange) throws IOException {
    String path = exchange.getRequestURI().getPath();
    String query = URLDecoder.decode(exchange.getRequestURI().getRawQuery() == null ? "" : exchange.getRequestURI().getRawQuery(), StandardCharsets.UTF_8);
    String form = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    String decoded = URLDecoder.decode(form, StandardCharsets.UTF_8);
    long now = Instant.now().getEpochSecond();
    switch (path) {
      // ---- Slack
      case "/slack-api/oauth.v2.access" -> reply(exchange, 200, decoded.contains("code=slack-code") && decoded.contains("client_secret=slack-secret")
          ? "{\"ok\":true,\"access_token\":\"xoxb-fake\",\"team\":{\"name\":\"Acme Workspace\"}}" : "{\"ok\":false,\"error\":\"invalid_code\"}");
      case "/slack-api/conversations.list" -> reply(exchange, "Bearer xoxb-fake".equals("Bearer " + bearer(exchange)) ? 200 : 401,
          "{\"ok\":true,\"channels\":[{\"id\":\"C0001ABCDE\",\"name\":\"general\"}],\"response_metadata\":{\"next_cursor\":\"\"}}");
      case "/slack-api/conversations.history" -> reply(exchange, 200, "{\"ok\":true,\"has_more\":false,\"messages\":["
          + "{\"type\":\"message\",\"ts\":\"" + now + ".000100\",\"text\":\"Standup moved to 10:00\",\"user\":\"U1\"},"
          + "{\"type\":\"message\",\"subtype\":\"channel_join\",\"ts\":\"" + now + ".000200\",\"text\":\"<@U2> has joined\"},"
          + "{\"type\":\"message\",\"ts\":\"" + (now - 86_400) + ".000100\",\"text\":\"Release notes are in the wiki\",\"user\":\"U1\"}]}");
      // ---- Atlassian
      case "/atl-auth/oauth/token" -> {
        tokenCalls.add(form);
        if (form.contains("\"authorization_code\"") && form.contains("atl-code") && form.contains("atl-secret")) {
          reply(exchange, 200, "{\"access_token\":\"atl-access\",\"refresh_token\":\"atl-refresh\",\"expires_in\":3600}");
        } else if (form.contains("\"refresh_token\"") && form.contains("atl-refresh")) {
          atlassianToken.set("atl-access-2");
          reply(exchange, 200, "{\"access_token\":\"atl-access-2\",\"refresh_token\":\"atl-refresh-2\",\"expires_in\":3600}");
        } else {
          reply(exchange, 403, "{\"error\":\"invalid_grant\"}");
        }
      }
      case "/atl-api/oauth/token/accessible-resources" -> reply(exchange, bearer(exchange).equals(atlassianToken.get()) ? 200 : 401,
          "[{\"id\":\"cloud-1\",\"name\":\"acme.atlassian.net\",\"scopes\":[\"read:confluence-content.all\"]}]");
      case "/atl-api/ex/confluence/cloud-1/wiki/rest/api/content/search" -> {
        boolean second = query.contains("cursor=abc");
        reply(exchange, bearer(exchange).equals(atlassianToken.get()) ? 200 : 401, second
            ? "{\"results\":[{\"id\":\"103\",\"title\":\"Holidays\",\"version\":{\"number\":1}}],\"_links\":{}}"
            : "{\"results\":[{\"id\":\"101\",\"title\":\"Onboarding\",\"version\":{\"number\":3}},{\"id\":\"102\",\"title\":\"Security\",\"version\":{\"number\":2}}],"
                + "\"_links\":{\"next\":\"/rest/api/content/search?cql=x&cursor=abc&limit=50\"}}");
      }
      case "/atl-api/ex/confluence/cloud-1/wiki/rest/api/content/101" -> {
        bodyReads.add("101");
        reply(exchange, 200, "{\"body\":{\"storage\":{\"value\":\"<h1>Welcome</h1><p>Hello &amp; welcome to Acme.</p><ul><li>Get a laptop</li><li>Meet the team</li></ul>\"}}}");
      }
      case "/atl-api/ex/confluence/cloud-1/wiki/rest/api/content/102" -> { bodyReads.add("102"); reply(exchange, 200, "{\"body\":{\"storage\":{\"value\":\"<p>Use the password manager.</p>\"}}}"); }
      case "/atl-api/ex/confluence/cloud-1/wiki/rest/api/content/103" -> { bodyReads.add("103"); reply(exchange, 200, "{\"body\":{\"storage\":{\"value\":\"<p>Twenty days of leave.</p>\"}}}"); }
      // ---- Google
      case "/g-token/token" -> reply(exchange, decoded.contains("code=g-code") || decoded.contains("refresh_token=g-refresh") ? 200 : 400,
          decoded.contains("refresh_token=g-refresh") ? "{\"access_token\":\"g-access-2\",\"expires_in\":3599}"
              : "{\"access_token\":\"g-access\",\"refresh_token\":\"g-refresh\",\"expires_in\":3599}");
      case "/g-api/drive/v3/about" -> reply(exchange, 200, "{\"user\":{\"displayName\":\"Dana\",\"emailAddress\":\"dana@example.com\"}}");
      case "/g-api/drive/v3/files" -> {
        boolean sub = query.contains("SUBFOLDER12345");
        reply(exchange, 200, sub
            ? "{\"files\":[{\"id\":\"sheet1\",\"name\":\"Budget\",\"mimeType\":\"application/vnd.google-apps.spreadsheet\",\"modifiedTime\":\"2026-10-01T10:00:00Z\"}]}"
            : "{\"files\":[{\"id\":\"doc1\",\"name\":\"Handbook\",\"mimeType\":\"application/vnd.google-apps.document\",\"modifiedTime\":\"2026-10-01T10:00:00Z\"},"
                + "{\"id\":\"SUBFOLDER12345\",\"name\":\"Finance\",\"mimeType\":\"application/vnd.google-apps.folder\"},"
                + "{\"id\":\"txt1\",\"name\":\"notes.txt\",\"mimeType\":\"text/plain\",\"modifiedTime\":\"2026-10-02T10:00:00Z\",\"size\":\"22\"},"
                + "{\"id\":\"zip1\",\"name\":\"photos.zip\",\"mimeType\":\"application/zip\",\"size\":\"500\"}]}");
      }
      case "/g-api/drive/v3/files/doc1/export" -> { bodyReads.add("doc1:" + query); exchange.sendResponseHeaders(200, 0); exchange.getResponseBody().write("# Handbook\nWork from anywhere on Fridays.".getBytes(StandardCharsets.UTF_8)); exchange.close(); }
      case "/g-api/drive/v3/files/sheet1/export" -> { bodyReads.add("sheet1:" + query); exchange.sendResponseHeaders(200, 0); exchange.getResponseBody().write("item,cost\nlaptop,1200".getBytes(StandardCharsets.UTF_8)); exchange.close(); }
      case "/g-api/drive/v3/files/txt1" -> { bodyReads.add("txt1"); exchange.sendResponseHeaders(200, 0); exchange.getResponseBody().write("plain text file body".getBytes(StandardCharsets.UTF_8)); exchange.close(); }
      // ---- Microsoft
      case "/ms-login/organizations/oauth2/v2.0/token" -> reply(exchange, decoded.contains("code=ms-code") && decoded.contains("code_verifier=") ? 200 : 400,
          "{\"access_token\":\"ms-access\",\"refresh_token\":\"ms-refresh\",\"expires_in\":3599}");
      case "/ms-graph/me" -> reply(exchange, 200, "{\"displayName\":\"Mia\",\"userPrincipalName\":\"mia@contoso.com\"}");
      case "/ms-graph/me/joinedTeams" -> reply(exchange, 200, "{\"value\":[{\"id\":\"team-1\",\"displayName\":\"Engineering\"}]}");
      case "/ms-graph/teams/team-1/channels" -> reply(exchange, 200, "{\"value\":[{\"id\":\"chan-1\",\"displayName\":\"General\"}]}");
      case "/ms-graph/teams/team-1/channels/chan-1/messages" -> {
        String today = Instant.now().toString();
        reply(exchange, 200, "{\"value\":["
            + "{\"id\":\"1\",\"messageType\":\"message\",\"createdDateTime\":\"" + today + "\",\"lastModifiedDateTime\":\"" + today + "\",\"from\":{\"user\":{\"displayName\":\"Robin\"}},"
            + "\"body\":{\"contentType\":\"html\",\"content\":\"<p>Deploys freeze on <b>Friday</b>.</p>\"}},"
            + "{\"id\":\"2\",\"messageType\":\"message\",\"createdDateTime\":\"" + today + "\",\"lastModifiedDateTime\":\"" + today + "\",\"from\":{\"user\":{\"displayName\":\"Lee\"}},"
            + "\"body\":{\"contentType\":\"text\",\"content\":\"Thanks, noted.\"}},"
            + "{\"id\":\"3\",\"messageType\":\"systemEventMessage\",\"createdDateTime\":\"" + today + "\",\"lastModifiedDateTime\":\"" + today + "\",\"body\":{\"contentType\":\"html\",\"content\":\"<systemEventMessage/>\"}},"
            + "{\"id\":\"4\",\"messageType\":\"message\",\"createdDateTime\":\"" + today + "\",\"lastModifiedDateTime\":\"" + today + "\",\"deletedDateTime\":\"" + today + "\","
            + "\"body\":{\"contentType\":\"text\",\"content\":\"deleted text\"}}]}");
      }
      default -> reply(exchange, 404, "{}");
    }
  }

  // ---- fixtures --------------------------------------------------------------------------------------------------

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    bodyReads.clear();
    tokenCalls.clear();
    atlassianToken.set("atl-access");
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('admin@test.local','Admin',:p,'ADMIN')").param("p", encoder.encode(PASSWORD)).update();
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-docs', 'Docs')").update();
  }

  private MockHttpSession login() throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"admin@test.local\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private String connectUrl(MockHttpSession admin, String provider) throws Exception {
    return mapper.readTree(mvc.perform(post("/api/integrations/" + provider + "/connect").session(admin).with(csrf())).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString()).path("authorizationUrl").asText();
  }

  private static String param(String url, String name) {
    for (String pair : url.substring(url.indexOf('?') + 1).split("&")) {
      if (pair.startsWith(name + "=")) return URLDecoder.decode(pair.substring(name.length() + 1), StandardCharsets.UTF_8);
    }
    return null;
  }

  private void connect(MockHttpSession admin, String provider, String code) throws Exception {
    String state = param(connectUrl(admin, provider), "state");
    mvc.perform(get("/api/integrations/" + provider + "/callback").param("code", code).param("state", state).session(admin))
        .andExpect(status().isFound()).andExpect(header().string("Location", "/plugins?connected=" + provider));
  }

  private void configure(MockHttpSession admin, String provider, String scopes) throws Exception {
    mvc.perform(put("/api/integrations/" + provider).session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":" + scopes + ",\"syncPolicy\":\"manual\",\"groupId\":\"tg-docs\"}")).andExpect(status().isOk());
  }

  private void sync(MockHttpSession admin, String provider) throws Exception {
    mvc.perform(post("/api/integrations/" + provider + "/sync").session(admin).with(csrf())).andExpect(status().isAccepted());
    await().atMost(Duration.ofSeconds(15)).until(() -> !jdbc.sql("SELECT sync_status FROM integrations WHERE provider = :p").param("p", provider)
        .query(String.class).single().equals("syncing"));
  }

  private List<String> titles(String provider) {
    return jdbc.sql("SELECT title FROM documents WHERE external_provider = :p ORDER BY title").param("p", provider).query(String.class).list();
  }

  private String markdown(String provider, String key) {
    return jdbc.sql("SELECT markdown FROM documents WHERE external_provider = :p AND external_key = :k").param("p", provider).param("k", key).query(String.class).single();
  }

  private String label(MockHttpSession admin, String provider) throws Exception {
    JsonNode list = mapper.readTree(mvc.perform(get("/api/integrations").session(admin)).andReturn().getResponse().getContentAsString());
    for (JsonNode row : list) if (row.path("provider").asText().equals(provider)) return row.path("connection").path("accountLabel").asText();
    return null;
  }

  // ---- authorization requests ------------------------------------------------------------------------------------

  @Test
  void eachProviderSendsItsDocumentedAuthorizationRequest() throws Exception {
    MockHttpSession admin = login();
    String slack = connectUrl(admin, "slack");
    assertThat(slack).contains("/slack-web/oauth/v2/authorize?");
    assertThat(param(slack, "scope")).isEqualTo("channels:read,channels:history");
    assertThat(param(slack, "code_challenge")).isNull();
    assertThat(param(slack, "redirect_uri")).isEqualTo("http://localhost:5173/api/integrations/slack/callback");

    String atlassian = connectUrl(admin, "confluence");
    assertThat(atlassian).contains("/atl-auth/authorize?");
    assertThat(param(atlassian, "audience")).isEqualTo("api.atlassian.com");
    assertThat(param(atlassian, "prompt")).isEqualTo("consent");
    assertThat(param(atlassian, "response_type")).isEqualTo("code");
    assertThat(param(atlassian, "scope")).contains("read:confluence-content.all").contains("offline_access");

    String google = connectUrl(admin, "drive");
    assertThat(google).contains("/g-auth/o/oauth2/v2/auth?");
    assertThat(param(google, "access_type")).isEqualTo("offline");
    assertThat(param(google, "prompt")).isEqualTo("consent");
    assertThat(param(google, "scope")).isEqualTo("https://www.googleapis.com/auth/drive.readonly");
    assertThat(param(google, "code_challenge")).isNull();

    String microsoft = connectUrl(admin, "teams");
    assertThat(microsoft).contains("/ms-login/organizations/oauth2/v2.0/authorize?");
    assertThat(param(microsoft, "code_challenge_method")).isEqualTo("S256");
    assertThat(param(microsoft, "response_mode")).isEqualTo("query");
    assertThat(param(microsoft, "scope")).contains("offline_access").contains("ChannelMessage.Read.All");
    assertThat(slack + atlassian + google + microsoft).doesNotContain("secret");
  }

  // ---- Slack -----------------------------------------------------------------------------------------------------

  @Test
  void slackChannelsBecomeOneItemPerDayWithoutSystemMessages() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "slack", "slack-code");
    assertThat(label(admin, "slack")).isEqualTo("Acme Workspace");
    configure(admin, "slack", "[\"#general\"]");
    sync(admin, "slack");
    assertThat(titles("slack")).hasSize(2).allMatch(t -> t.startsWith("#general · "));
    String today = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd").withZone(java.time.ZoneOffset.UTC).format(Instant.now());
    String text = markdown("slack", "general:" + today);
    assertThat(text).contains("Standup moved to 10:00").doesNotContain("has joined");
    assertThat(jdbc.sql("SELECT DISTINCT group_id FROM documents WHERE external_provider = 'slack'").query(String.class).list()).containsExactly("tg-docs");
  }

  @Test
  void slackAsksTheAppToBeInvitedWhenTheChannelIsNotFound() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "slack", "slack-code");
    configure(admin, "slack", "[\"nonexistent\"]");
    sync(admin, "slack");
    assertThat(titles("slack")).isEmpty();
    assertThat(jdbc.sql("SELECT last_error FROM integrations WHERE provider = 'slack'").query(String.class).single()).isEqualTo("source-failed");
  }

  // ---- Confluence ------------------------------------------------------------------------------------------------

  @Test
  void confluencePagesAreListedAcrossPagesAndBodiesAreReadOnlyWhenTheVersionChanges() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "confluence", "atl-code");
    assertThat(label(admin, "confluence")).isEqualTo("acme.atlassian.net");
    assertThat(jdbc.sql("SELECT refresh_token IS NOT NULL AND expires_at IS NOT NULL FROM integration_connections WHERE provider = 'confluence'").query(Boolean.class).single()).isTrue();
    assertThat(jdbc.sql("SELECT encode(token, 'escape') FROM integration_connections WHERE provider = 'confluence'").query(String.class).single()).doesNotContain("atl-access");
    configure(admin, "confluence", "[\"ENG\"]");
    sync(admin, "confluence");
    assertThat(titles("confluence")).containsExactly("ENG · Holidays", "ENG · Onboarding", "ENG · Security");
    assertThat(markdown("confluence", "ENG:101")).contains("Hello & welcome to Acme.").contains("Get a laptop").doesNotContain("<p>").doesNotContain("&amp;");
    assertThat(bodyReads).containsExactlyInAnyOrder("101", "102", "103");
    bodyReads.clear();
    sync(admin, "confluence");
    assertThat(bodyReads).isEmpty();
  }

  @Test
  void anExpiredTokenIsRefreshedBeforeTheSyncAndTheRotatedRefreshTokenIsKept() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "confluence", "atl-code");
    configure(admin, "confluence", "[\"ENG\"]");
    jdbc.sql("UPDATE integration_connections SET expires_at = now() - interval '5 minutes' WHERE provider = 'confluence'").update();
    sync(admin, "confluence");
    assertThat(tokenCalls.stream().filter(c -> c.contains("\"refresh_token\"")).count()).isEqualTo(1L);
    assertThat(titles("confluence")).hasSize(3);
    assertThat(jdbc.sql("SELECT expires_at > now() + interval '30 minutes' FROM integration_connections WHERE provider = 'confluence'").query(Boolean.class).single()).isTrue();
    // The next expiry must present the rotated refresh token, not the first one.
    jdbc.sql("UPDATE integration_connections SET expires_at = now() - interval '5 minutes' WHERE provider = 'confluence'").update();
    sync(admin, "confluence");
    List<String> refreshes = tokenCalls.stream().filter(c -> c.contains("\"refresh_token\"")).toList();
    assertThat(refreshes).hasSize(2);
    assertThat(refreshes.get(1)).contains("atl-refresh-2");
  }

  @Test
  void aTokenThatCannotBeRefreshedMeansTheAccountMustBeConnectedAgain() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "confluence", "atl-code");
    configure(admin, "confluence", "[\"ENG\"]");
    jdbc.sql("UPDATE integration_connections SET expires_at = now() - interval '5 minutes', refresh_token = NULL WHERE provider = 'confluence'").update();
    mvc.perform(post("/api/integrations/confluence/sync").session(admin).with(csrf())).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.reason").value("not-connected"));
  }

  // ---- Google Drive ----------------------------------------------------------------------------------------------

  @Test
  void driveFoldersAreWalkedAndGoogleDocsAreExportedAsMarkdown() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "drive", "g-code");
    assertThat(label(admin, "drive")).isEqualTo("dana@example.com");
    configure(admin, "drive", "[\"FOLDERID1234567890\"]");
    sync(admin, "drive");
    assertThat(titles("drive")).containsExactly("Budget", "Handbook", "notes.txt");
    assertThat(markdown("drive", "FOLDERID1234567890:doc1")).contains("Work from anywhere on Fridays.");
    assertThat(markdown("drive", "FOLDERID1234567890:sheet1")).contains("laptop,1200");
    assertThat(markdown("drive", "FOLDERID1234567890:txt1")).isEqualTo("plain text file body");
    assertThat(bodyReads).anyMatch(r -> r.startsWith("doc1:") && r.contains("mimeType=text/markdown"));
    assertThat(bodyReads).anyMatch(r -> r.startsWith("sheet1:") && r.contains("mimeType=text/csv"));
    bodyReads.clear();
    sync(admin, "drive");
    assertThat(bodyReads).isEmpty(); // modifiedTime unchanged
  }

  // ---- Microsoft Teams -------------------------------------------------------------------------------------------

  @Test
  void teamsChannelMessagesBecomeOneItemPerDayWithoutSystemOrDeletedMessages() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "teams", "ms-code");
    assertThat(label(admin, "teams")).isEqualTo("mia@contoso.com");
    configure(admin, "teams", "[\"Engineering/General\"]");
    sync(admin, "teams");
    assertThat(titles("teams")).hasSize(1);
    String text = jdbc.sql("SELECT markdown FROM documents WHERE external_provider = 'teams'").query(String.class).single();
    assertThat(text).contains("Robin: Deploys freeze on Friday.").contains("Lee: Thanks, noted.").doesNotContain("deleted text").doesNotContain("systemEvent");
  }

  @Test
  void aTeamsSourceMustNameTeamAndChannel() throws Exception {
    MockHttpSession admin = login();
    connect(admin, "teams", "ms-code");
    configure(admin, "teams", "[\"JustOneName\", \"Engineering/Missing\"]");
    sync(admin, "teams");
    assertThat(titles("teams")).isEmpty();
    assertThat(jdbc.sql("SELECT last_error FROM integrations WHERE provider = 'teams'").query(String.class).single()).isEqualTo("source-failed");
  }

  @Test
  void aWrongCodeStoresNothingForAnyProvider() throws Exception {
    MockHttpSession admin = login();
    for (String provider : List.of("slack", "confluence", "drive", "teams")) {
      String state = param(connectUrl(admin, provider), "state");
      mvc.perform(get("/api/integrations/" + provider + "/callback").param("code", "wrong").param("state", state).session(admin))
          .andExpect(header().string("Location", "/plugins?error=exchange-failed"));
    }
    assertThat(jdbc.sql("SELECT count(*) FROM integration_connections").query(Long.class).single()).isZero();
  }
}
