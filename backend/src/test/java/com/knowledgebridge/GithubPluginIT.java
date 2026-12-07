package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.integrations.IntegrationService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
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

/** The GitHub plugin against a fake GitHub on localhost: OAuth with PKCE, token storage, sync, updates and removals. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=",
    "KB_GITHUB_CLIENT_ID=test-client", "KB_GITHUB_CLIENT_SECRET=test-secret", "KB_PUBLIC_URL=http://localhost:5173"})
class GithubPluginIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final String TOKEN = "gho_faketoken";

  // ---- fake GitHub ---------------------------------------------------------------------------------------------
  private static HttpServer github;
  private static final AtomicReference<String> readmeSha = new AtomicReference<>("sha-readme-1");
  private static final AtomicReference<Boolean> includeOld = new AtomicReference<>(true);
  private static final AtomicReference<Boolean> rejectToken = new AtomicReference<>(false);
  private static final AtomicReference<Boolean> failTree = new AtomicReference<>(false);
  private static final AtomicReference<Boolean> serveCommit = new AtomicReference<>(false);
  private static final AtomicReference<Boolean> failGuide = new AtomicReference<>(false);
  private static final AtomicReference<Boolean> rateLimit = new AtomicReference<>(false);
  private static final java.util.concurrent.atomic.AtomicInteger treeRequests = new java.util.concurrent.atomic.AtomicInteger();
  private static final List<String> rawRequests = Collections.synchronizedList(new ArrayList<>());
  private static final List<String> tokenForms = Collections.synchronizedList(new ArrayList<>());

  @BeforeAll
  static void startGithub() throws IOException {
    github = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    github.createContext("/", GithubPluginIT::handle);
    github.start();
  }

  @AfterAll
  static void stopGithub() {
    github.stop(0);
  }

  @DynamicPropertySource
  static void urls(DynamicPropertyRegistry registry) throws IOException {
    String base = "http://127.0.0.1:" + github.getAddress().getPort();
    registry.add("kb.github.web-base", () -> base);
    registry.add("kb.github.api-base", () -> base);
  }

  private static void reply(HttpExchange exchange, int status, String body) throws IOException {
    byte[] data = body.getBytes(StandardCharsets.UTF_8);
    exchange.sendResponseHeaders(status, data.length);
    exchange.getResponseBody().write(data);
    exchange.close();
  }

  private static void handle(HttpExchange exchange) throws IOException {
    String path = exchange.getRequestURI().getPath();
    String query = exchange.getRequestURI().getRawQuery() == null ? "" : exchange.getRequestURI().getRawQuery();
    if (path.equals("/login/oauth/access_token")) {
      String form = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
      tokenForms.add(URLDecoder.decode(form, StandardCharsets.UTF_8));
      boolean good = form.contains("code=good-code") && form.contains("client_secret=test-secret") && form.contains("code_verifier=");
      reply(exchange, 200, good ? "{\"access_token\":\"" + TOKEN + "\",\"token_type\":\"bearer\",\"scope\":\"public_repo\"}"
          : "{\"error\":\"bad_verification_code\"}");
      return;
    }
    String auth = exchange.getRequestHeaders().getFirst("Authorization");
    if (rejectToken.get() || !("Bearer " + TOKEN).equals(auth)) {
      reply(exchange, 401, "{\"message\":\"Bad credentials\"}");
      return;
    }
    switch (path) {
      case "/user" -> reply(exchange, 200, "{\"login\":\"octo-admin\"}");
      case "/repos/acme/handbook" -> reply(exchange, 200, "{\"default_branch\":\"main\"}");
      case "/repos/acme/handbook/commits/main" -> reply(exchange, serveCommit.get() ? 200 : 404,
          serveCommit.get() ? "{\"sha\":\"c-" + readmeSha.get() + "-" + includeOld.get() + "\"}" : "{}");
      case "/repos/acme/handbook/git/trees/main" -> {
        treeRequests.incrementAndGet();
        if (rateLimit.get()) {
          exchange.getResponseHeaders().add("Retry-After", "120");
          reply(exchange, 429, "{\"message\":\"rate limited\"}");
          return;
        }
        reply(exchange, failTree.get() ? 500 : 200, failTree.get() ? "{}" : "{\"truncated\":false,\"tree\":["
          + "{\"path\":\"README.md\",\"type\":\"blob\",\"sha\":\"" + readmeSha.get() + "\",\"size\":40},"
          + "{\"path\":\"docs\",\"type\":\"tree\",\"sha\":\"t1\"},"
          + "{\"path\":\"docs/guide.md\",\"type\":\"blob\",\"sha\":\"sha-guide\",\"size\":40},"
          + (includeOld.get() ? "{\"path\":\"docs/old.txt\",\"type\":\"blob\",\"sha\":\"sha-old\",\"size\":30}," : "")
          + "{\"path\":\"logo.png\",\"type\":\"blob\",\"sha\":\"sha-png\",\"size\":500},"
          + "{\"path\":\"docs/huge.md\",\"type\":\"blob\",\"sha\":\"sha-huge\",\"size\":999999}]}");
      }
      case "/repos/acme/handbook/contents/README.md" -> { rawRequests.add("README.md"); reply(exchange, 200, "Handbook " + readmeSha.get() + " refunds take five days."); }
      case "/repos/acme/handbook/contents/docs/guide.md" -> {
        rawRequests.add("docs/guide.md");
        reply(exchange, failGuide.get() ? 500 : 200, failGuide.get() ? "{}" : "Guide: shipping is free.");
      }
      case "/repos/acme/handbook/contents/docs/old.txt" -> { rawRequests.add("docs/old.txt"); reply(exchange, 200, "Old notes."); }
      default -> reply(exchange, 404, "{\"message\":\"Not Found\"}");
    }
  }

  // ---- fixtures --------------------------------------------------------------------------------------------------

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;
  @Autowired com.knowledgebridge.integrations.IntegrationSync syncEngine;

  long adminId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    readmeSha.set("sha-readme-1");
    includeOld.set(true);
    rejectToken.set(false);
    failTree.set(false);
    serveCommit.set(false);
    failGuide.set(false);
    rateLimit.set(false);
    treeRequests.set(0);
    rawRequests.clear();
    tokenForms.clear();
    adminId = user("admin@test.local", "Admin", "ADMIN");
    user("alice@test.local", "Alice", "USER");
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-docs', 'Docs')").update();
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isOk())
        .andReturn().getRequest().getSession(false);
  }

  private JsonNode json(String body) throws Exception {
    return mapper.readTree(body);
  }

  private String connectUrl(MockHttpSession admin) throws Exception {
    return json(mvc.perform(post("/api/integrations/github/connect").session(admin).with(csrf())).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString()).path("authorizationUrl").asText();
  }

  private static String param(String url, String name) {
    for (String pair : url.substring(url.indexOf('?') + 1).split("&")) {
      if (pair.startsWith(name + "=")) return URLDecoder.decode(pair.substring(name.length() + 1), StandardCharsets.UTF_8);
    }
    return null;
  }

  private void connect(MockHttpSession admin) throws Exception {
    String state = param(connectUrl(admin), "state");
    mvc.perform(get("/api/integrations/github/callback").param("code", "good-code").param("state", state).session(admin))
        .andExpect(status().isFound()).andExpect(header().string("Location", "/plugins?connected=github"));
  }

  private void configure(MockHttpSession admin, String scopes, String group) throws Exception {
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":" + scopes + ",\"syncPolicy\":\"manual\",\"groupId\":" + (group == null ? "null" : "\"" + group + "\"") + "}"))
        .andExpect(status().isOk());
  }

  private void sync(MockHttpSession admin) throws Exception {
    mvc.perform(post("/api/integrations/github/sync").session(admin).with(csrf())).andExpect(status().isAccepted());
    await().atMost(Duration.ofSeconds(15)).until(() -> !jdbc.sql("SELECT sync_status FROM integrations WHERE provider = 'github'")
        .query(String.class).single().equals("syncing"));
  }

  private long mirrored() {
    return jdbc.sql("SELECT count(*) FROM documents WHERE external_provider = 'github'").query(Long.class).single();
  }

  // ---- tests -----------------------------------------------------------------------------------------------------

  @Test
  void connectIsForAdministratorsAndSendsAPkceAuthorizationRequest() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    // A person may connect their own account only once an administrator has switched the plugin on.
    mvc.perform(post("/api/integrations/github/connect").session(alice).with(csrf())).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.reason").value("plugin-off"));

    String url = connectUrl(login("admin@test.local"));
    assertThat(url).startsWith("http://127.0.0.1:" + github.getAddress().getPort() + "/login/oauth/authorize?");
    assertThat(param(url, "client_id")).isEqualTo("test-client");
    assertThat(param(url, "redirect_uri")).isEqualTo("http://localhost:5173/api/integrations/github/callback");
    assertThat(param(url, "scope")).isEqualTo("read:user public_repo");
    assertThat(param(url, "code_challenge_method")).isEqualTo("S256");
    assertThat(param(url, "code_challenge")).hasSize(43);
    assertThat(param(url, "state")).hasSizeGreaterThanOrEqualTo(43);
    assertThat(url).doesNotContain("test-secret");
    assertThat(jdbc.sql("SELECT count(*) FROM integration_oauth_states").query(Long.class).single()).isEqualTo(1L);

    mvc.perform(post("/api/integrations/slack/connect").session(login("admin@test.local")).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("provider-not-configured"));
  }

  @Test
  void theCallbackStoresAnEncryptedTokenOnceAndOnlyForTheStarter() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String url = connectUrl(admin);
    String state = param(url, "state");
    String challenge = param(url, "code_challenge");

    mvc.perform(get("/api/integrations/github/callback").param("code", "good-code").param("state", "forged").session(admin))
        .andExpect(header().string("Location", "/plugins?error=invalid-state"));
    mvc.perform(get("/api/integrations/github/callback").param("code", "good-code").param("state", state).session(admin))
        .andExpect(status().isFound()).andExpect(header().string("Location", "/plugins?connected=github"));

    // The verifier GitHub received hashes to the challenge in the authorization URL.
    String form = tokenForms.get(0);
    String verifier = form.substring(form.indexOf("code_verifier=") + "code_verifier=".length()).split("&")[0];
    assertThat(IntegrationService.challenge(verifier)).isEqualTo(challenge);

    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[2].connection.status").value("connected"))
        .andExpect(jsonPath("$[2].connection.accountLabel").value("octo-admin")).andExpect(jsonPath("$[2].status").value("connected"));
    assertThat(jdbc.sql("SELECT encode(token, 'escape') FROM integration_connections").query(String.class).single()).doesNotContain(TOKEN);
    assertThat(mvc.perform(get("/api/integrations").session(admin)).andReturn().getResponse().getContentAsString()).doesNotContain(TOKEN);

    // The state was consumed: replaying it fails.
    mvc.perform(get("/api/integrations/github/callback").param("code", "good-code").param("state", state).session(admin))
        .andExpect(header().string("Location", "/plugins?error=invalid-state"));
  }

  @Test
  void aBadCodeIsReportedAndStoresNothing() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String state = param(connectUrl(admin), "state");
    mvc.perform(get("/api/integrations/github/callback").param("code", "wrong").param("state", state).session(admin))
        .andExpect(header().string("Location", "/plugins?error=exchange-failed"));
    mvc.perform(get("/api/integrations/github/callback").param("error", "access_denied").session(admin))
        .andExpect(header().string("Location", "/plugins?error=access-denied"));
    assertThat(jdbc.sql("SELECT count(*) FROM integration_connections").query(Long.class).single()).isZero();
  }

  private JsonNode runs(MockHttpSession admin) throws Exception {
    return json(mvc.perform(get("/api/integrations/github/runs").session(admin)).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString());
  }

  @Test
  void aSourceMappedToItsOwnGroupSyncsThereAndOneWithNoGroupIsNotSynced() throws Exception {
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-eng', 'Engineering')").update();
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":[\"acme/handbook\"],\"syncPolicy\":\"manual\",\"groupId\":\"tg-docs\","
            + "\"sourceGroups\":{\"acme/handbook\":\"tg-eng\"}}")).andExpect(status().isOk());
    sync(admin);
    assertThat(jdbc.sql("SELECT DISTINCT group_id FROM documents WHERE external_provider = 'github'").query(String.class).list())
        .containsExactly("tg-eng");

    // No plugin group and no group for the source: default deny, nothing new is synced from it.
    jdbc.sql("UPDATE integrations SET group_id = NULL, source_groups = '{\"acme/other\":\"tg-eng\"}' WHERE provider = 'github'")
        .update();
    jdbc.sql("UPDATE integrations SET scopes = '[\"acme/handbook\",\"acme/other\"]' WHERE provider = 'github'").update();
    jdbc.sql("DELETE FROM documents WHERE external_provider = 'github'").update();
    sync(admin);
    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE external_key LIKE 'acme/handbook:%'").query(Long.class).single())
        .isZero();
    assertThat(runs(admin).get(0).path("failures").toString()).contains("no-group");
  }

  @Test
  void anUnchangedRepositoryIsNotListedAgainAndEveryRunIsRecorded() throws Exception {
    serveCommit.set(true);
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    assertThat(treeRequests.get()).isEqualTo(1);
    rawRequests.clear();

    // Nothing changed upstream: the head commit is the same, so the repository is not listed and nothing is written.
    sync(admin);
    assertThat(treeRequests.get()).isEqualTo(1);
    assertThat(rawRequests).isEmpty();
    JsonNode history = runs(admin);
    assertThat(history.size()).isEqualTo(2);
    assertThat(history.get(0).path("outcome").asText()).isEqualTo("ok");
    assertThat(history.get(0).path("skippedSources").asInt()).isEqualTo(1);
    assertThat(history.get(0).path("created").asInt() + history.get(0).path("updated").asInt()).isZero();
    assertThat(history.get(1).path("created").asInt()).isEqualTo(3);
    assertThat(history.get(1).path("trigger").asText()).isEqualTo("manual");

    // One file changes: the commit moves, the repository is listed again and exactly that file is fetched.
    readmeSha.set("sha-readme-2");
    sync(admin);
    assertThat(treeRequests.get()).isEqualTo(2);
    assertThat(rawRequests).containsExactly("README.md");
    JsonNode latest = runs(admin).get(0);
    assertThat(latest.path("updated").asInt()).isEqualTo(1);
    assertThat(latest.path("unchanged").asInt()).isEqualTo(2);
    mvc.perform(get("/api/integrations/github/runs").session(login("alice@test.local"))).andExpect(status().isForbidden());
  }

  @Test
  void oneUnreadableFileDoesNotStopItsRepositoryAndARetryPicksItUp() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    failGuide.set(true);
    sync(admin);
    assertThat(mirrored()).isEqualTo(2L);
    JsonNode failures = runs(admin).get(0).path("failures");
    assertThat(failures.size()).isEqualTo(1);
    assertThat(failures.get(0).path("item").asText()).isEqualTo("docs/guide.md");
    assertThat(failures.get(0).path("code").asText()).isEqualTo("unavailable");
    assertThat(jdbc.sql("SELECT last_error FROM integrations WHERE provider = 'github'").query(String.class).single())
        .isEqualTo("source-failed");

    failGuide.set(false);
    sync(admin);
    assertThat(mirrored()).isEqualTo(3L);
    assertThat(runs(admin).get(0).path("failures").size()).isZero();
    assertThat(jdbc.sql("SELECT failure_streak FROM integrations WHERE provider = 'github'").query(Integer.class).single()).isZero();
  }

  @Test
  void aRateLimitPausesScheduledSyncsAndAdministratorsAreToldAfterTwoFailedRuns() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    rateLimit.set(true);
    sync(admin);
    assertThat(runs(admin).get(0).path("outcome").asText()).isEqualTo("rate-limited");
    Long wait = jdbc.sql("SELECT EXTRACT(EPOCH FROM retry_after - now())::bigint FROM integrations WHERE provider = 'github'")
        .query(Long.class).single();
    assertThat(wait).isBetween(100L, 121L);
    assertThat(jdbc.sql("SELECT count(*) FROM notifications WHERE tag = 'plugin-github'").query(Long.class).single()).isZero();
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[2].retryAfter").isNotEmpty())
        .andExpect(jsonPath("$[2].failureStreak").value(1));

    // A second failed run tells every administrator once, with where to look.
    sync(admin);
    assertThat(jdbc.sql("SELECT title FROM notifications WHERE tag = 'plugin-github' AND user_id = :u").param("u", adminId)
        .query(String.class).list()).containsExactly("GitHub sync failed 2 times in a row");
    assertThat(jdbc.sql("""
        SELECT count(*) FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.tag = 'plugin-github' AND u.role = 'USER'""")
        .query(Long.class).single()).isZero();

    // Scheduled syncs wait for the provider's Retry-After.
    jdbc.sql("UPDATE integrations SET sync_policy = 'hourly', last_attempt_at = now() - interval '2 hours' WHERE provider = 'github'")
        .update();
    long before = jdbc.sql("SELECT count(*) FROM integration_runs").query(Long.class).single();
    syncEngine.tick();
    assertThat(jdbc.sql("SELECT count(*) FROM integration_runs").query(Long.class).single()).isEqualTo(before);
  }

  @Test
  void syncMirrorsReadableFilesIntoTheChosenGroupAndSkipsTheRest() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);

    assertThat(mirrored()).isEqualTo(3L); // README.md, docs/guide.md, docs/old.txt; not logo.png, not the 1 MB file
    assertThat(jdbc.sql("SELECT DISTINCT group_id FROM documents WHERE external_provider = 'github'").query(String.class).list()).containsExactly("tg-docs");
    assertThat(jdbc.sql("SELECT title FROM documents WHERE external_key = 'acme/handbook:docs/guide.md'").query(String.class).single())
        .isEqualTo("acme/handbook · docs/guide.md");
    assertThat(jdbc.sql("SELECT owner_id FROM documents WHERE external_provider = 'github' LIMIT 1").query(Long.class).single()).isEqualTo(adminId);
    assertThat(jdbc.sql("SELECT sync_status FROM integrations WHERE provider = 'github'").query(String.class).single()).isEqualTo("idle");
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[2].lastSyncedAt").isNotEmpty()).andExpect(jsonPath("$[2].groupId").value("tg-docs"));
    assertThat(rawRequests).containsExactlyInAnyOrder("README.md", "docs/guide.md", "docs/old.txt");
  }

  @Test
  void aSecondSyncOnlyTouchesWhatChangedAndRemovesWhatDisappeared() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    rawRequests.clear();

    readmeSha.set("sha-readme-2");
    includeOld.set(false);
    sync(admin);

    assertThat(rawRequests).containsExactly("README.md");
    assertThat(mirrored()).isEqualTo(2L);
    assertThat(jdbc.sql("SELECT external_sha FROM documents WHERE external_key = 'acme/handbook:README.md'").query(String.class).single()).isEqualTo("sha-readme-2");
    assertThat(jdbc.sql("SELECT markdown FROM documents WHERE external_key = 'acme/handbook:README.md'").query(String.class).single()).contains("sha-readme-2");
    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE external_key = 'acme/handbook:docs/old.txt'").query(Long.class).single()).isZero();

  }

  @Test
  void aRepositoryThatCannotBeReadKeepsWhatItAlreadyContributed() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    failTree.set(true);
    sync(admin);
    assertThat(mirrored()).isEqualTo(3L);
    assertThat(jdbc.sql("SELECT last_error FROM integrations WHERE provider = 'github'").query(String.class).single()).isEqualTo("source-failed");
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[2].status").value("error")).andExpect(jsonPath("$[2].message").value("source-failed"));
  }

  @Test
  void aRepositoryRemovedFromTheScopesTakesItsItemsAway() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    assertThat(mirrored()).isEqualTo(3L);
    configure(admin, "[\"acme/missing\"]", "tg-docs");
    // acme/missing does not exist (404); handbook is no longer a source, so its items go.
    sync(admin);
    assertThat(mirrored()).isZero();
  }

  @Test
  void anItemTrashedByTheAdministratorIsNotBroughtBack() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    jdbc.sql("UPDATE documents SET deleted_at = now() WHERE external_key = 'acme/handbook:docs/guide.md'").update();
    rawRequests.clear();
    sync(admin);
    assertThat(rawRequests).isEmpty();
    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE external_key = 'acme/handbook:docs/guide.md' AND deleted_at IS NOT NULL").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void revokedAuthorizationStopsTheRunWithoutDeletingAnything() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    rejectToken.set(true);
    sync(admin);
    assertThat(mirrored()).isEqualTo(3L);
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[2].status").value("error")).andExpect(jsonPath("$[2].message").value("unauthorized"));
  }

  @Test
  void aSyncNeedsAConnectionAGroupAndSources() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/integrations/github/sync").session(admin).with(csrf())).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("choose-group"));
    configure(admin, "[]", "tg-docs");
    mvc.perform(post("/api/integrations/github/sync").session(admin).with(csrf())).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("choose-sources"));
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    mvc.perform(post("/api/integrations/github/sync").session(admin).with(csrf())).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("not-connected"));
    mvc.perform(post("/api/integrations/github/sync").session(login("alice@test.local")).with(csrf())).andExpect(status().isForbidden());
  }

  @Test
  void theTargetGroupMustExistAndNotBeInTrash() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String body = "{\"scopes\":[],\"syncPolicy\":\"manual\",\"groupId\":\"%s\"}";
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON).content(body.formatted("nope")))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("unknown-group"));
    jdbc.sql("UPDATE access_groups SET deleted_at = now() WHERE id = 'tg-docs'").update();
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON).content(body.formatted("tg-docs")))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("unknown-group"));
  }

  @Test
  void disconnectingRemovesTheTokenAndKeepsTheMirroredItems() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    connect(admin);
    configure(admin, "[\"acme/handbook\"]", "tg-docs");
    sync(admin);
    mvc.perform(delete("/api/integrations/github/connection").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(jdbc.sql("SELECT count(*) FROM integration_connections").query(Long.class).single()).isZero();
    assertThat(mirrored()).isEqualTo(3L);
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[2].status").value("not-connected")).andExpect(jsonPath("$[2].connection.status").value("not-connected"));
    mvc.perform(post("/api/integrations/github/sync").session(admin).with(csrf())).andExpect(jsonPath("$.reason").value("not-connected"));
  }
}
