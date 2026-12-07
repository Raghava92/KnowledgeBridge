package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.query.ResponseCache;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** The answer cache's keys and administration, per-person library items, and clearing the activity log. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CacheAndLibraryIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired ResponseCache cache;

  long adminId;
  long aliceId;
  long bobId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    cache.save(new ResponseCache.Settings(true, 24));
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
    bobId = user("bob@test.local", "Bob", "USER");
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

  private JsonNode body(ResultActions r) throws Exception {
    return mapper.readTree(r.andReturn().getResponse().getContentAsString());
  }

  private KbPrincipal principal(long id, String email, String role) {
    return new KbPrincipal(id, email, email, role, "h");
  }

  private String doc(String title, String group) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, status, owner_id) VALUES (:i, :g, :t, 'note', 'completed', :o)")
        .param("i", id).param("g", group).param("t", title).param("o", adminId).update();
    return id.toString();
  }

  // ---- cache keys -------------------------------------------------------------------------------------------

  @Test
  void peopleWithTheSameAccessShareAKeyAndEverythingElseSeparatesThem() {
    jdbc.sql("INSERT INTO group_members(user_id, group_id) VALUES (:u, 'kb-eng')").param("u", bobId).update();
    doc("Refund policy", "kb-all");
    KbPrincipal alice = principal(aliceId, "alice@test.local", "USER");
    KbPrincipal bob = principal(bobId, "bob@test.local", "USER");

    String first = cache.key("answer", alice, "How long do refunds take?", "m1", "balanced");

    assertThat(first).isNotNull().hasSize(64);
    assertThat(cache.key("answer", alice, "  how LONG do refunds take ", "m1", "balanced")).isEqualTo(first);
    // The model and the tone only change the wording, which a reused answer gets afresh: one entry per question.
    assertThat(cache.key("answer", alice, "How long do refunds take?", "m2", "balanced")).isEqualTo(first);
    assertThat(cache.key("answer", alice, "How long do refunds take?", "m1", "friendly")).isEqualTo(first);
    assertThat(cache.key("search", alice, "How long do refunds take?", "m1", "balanced")).isNotEqualTo(first);
    // Bob can read another group, so he must never be served what Alice's narrower access produced.
    assertThat(cache.key("answer", bob, "How long do refunds take?", "m1", "balanced")).isNotEqualTo(first);
  }

  @Test
  void anyChangeToTheKnowledgeChangesSearchKeysAndAnEditToACitedItemRetiresItsAnswers() throws Exception {
    KbPrincipal alice = principal(aliceId, "alice@test.local", "USER");
    String id = doc("Refund policy", "kb-all");
    String answerKey = cache.key("answer", alice, "q", "m", "balanced");
    String before = cache.key("search", alice, "q", "", "");
    cache.store(answerKey, "answer", Map.of("kind", "answer", "citations", java.util.List.of(Map.of("sourceId", id, "snippet", "refunds"))),
        "s", "q");
    Thread.sleep(5);
    var saved = cache.get(answerKey).orElseThrow();
    long version = cache.version();
    assertThat(cache.valid(alice, saved, java.util.List.of(id))).isTrue();

    doc("Another", "kb-all");
    String added = cache.key("search", alice, "q", "", "");
    assertThat(cache.version()).as("the library changed").isGreaterThan(version);
    assertThat(cache.valid(alice, saved, java.util.List.of(id))).as("an unrelated new item does not touch the answer").isTrue();

    jdbc.sql("UPDATE documents SET revision = revision + 1, updated_at = now() WHERE id = CAST(:i AS uuid)").param("i", id).update();
    String edited = cache.key("search", alice, "q", "", "");
    assertThat(cache.valid(alice, saved, java.util.List.of(id))).as("the cited item was edited").isFalse();
    jdbc.sql("UPDATE documents SET locked = TRUE WHERE id = CAST(:i AS uuid)").param("i", id).update();
    String locked = cache.key("search", alice, "q", "", "");
    jdbc.sql("UPDATE documents SET locked = FALSE, deleted_at = now() WHERE id = CAST(:i AS uuid)").param("i", id).update();
    String deleted = cache.key("search", alice, "q", "", "");

    assertThat(java.util.List.of(before, added, edited, locked, deleted)).doesNotHaveDuplicates();
    assertThat(cache.key("answer", alice, "q", "m", "balanced")).isEqualTo(answerKey);
  }

  @Test
  void aVerifiedRewordingBecomesAWordingOfTheSameEntryNotACopy() throws Exception {
    KbPrincipal alice = principal(aliceId, "alice@test.local", "USER");
    String id = doc("Leave policy", "kb-all");
    var answer = Map.of("kind", "answer", "answer", "Employees get 25 days of annual leave.",
        "citations", java.util.List.of(Map.of("sourceId", id, "snippet", "Full-time employees receive 25 days of paid annual leave")));
    var first = cache.lookup("answer", alice, "How many annual leave days do employees get?", "m", "balanced");
    var second = cache.lookup("answer", alice, "How much annual leave can I take?", "m", "friendly");
    var other = cache.lookup("answer", alice, "How many sick days do employees get?", "m", "balanced");

    cache.store(first.key(), "answer", answer, first.scope(), "How many annual leave days do employees get?");
    cache.store(second.key(), "answer", answer, second.scope(), "How much annual leave can I take?");
    cache.store(other.key(), "answer", answer, other.scope(), "How many sick days do employees get?");

    var page = cache.entries("", 0, 10);
    assertThat(page.total()).as("the sick-leave question is a different question").isEqualTo(2);
    var leave = page.entries().stream().filter(e -> e.question().startsWith("How many annual")).findFirst().orElseThrow();
    assertThat(leave.askedAs()).containsExactly("How much annual leave can I take?");
    assertThat(cache.get(second.key())).as("the second wording finds the entry directly").isPresent()
        .get().extracting(ResponseCache.Stored::key).isEqualTo(first.key());
    assertThat(cache.similar(first.scope(), "Annual leave days per employee?")).extracting(ResponseCache.Stored::key).contains(first.key());
  }

  @Test
  void storedEntriesAreReusedUntilTheyExpireAndDisablingStopsKeys() {
    KbPrincipal alice = principal(aliceId, "alice@test.local", "USER");
    String key = cache.key("answer", alice, "q", "m", "balanced");

    assertThat(cache.get(key)).isEmpty();
    cache.store(key, "answer", Map.of("answer", "x"));
    assertThat(cache.get(key)).isPresent();
    assertThat(cache.get(key).orElseThrow().json()).contains("\"answer\"");
    assertThat(cache.stats().entries()).isEqualTo(1);
    assertThat(cache.stats().reuses()).isGreaterThanOrEqualTo(2);

    jdbc.sql("UPDATE answer_cache SET expires_at = now() - interval '1 minute'").update();
    assertThat(cache.get(key)).isEmpty();

    cache.save(new ResponseCache.Settings(false, 24));
    assertThat(cache.key("answer", alice, "q", "m", "balanced")).isNull();
  }

  @Test
  void savedAnswersCanBeListedSearchedAndRemovedOneByOneOrByKnowledge() {
    Map<String, Object> first = Map.of("kind", "answer", "answer", "Twenty working days of annual leave.", "citations", java.util.List.of(Map.of("sourceId", "doc-a", "snippet", "20 days")));
    Map<String, Object> second = Map.of("kind", "answer", "answer", "Ten sick days.", "citations", java.util.List.of(Map.of("sourceId", "doc-b", "snippet", "10 days")));
    cache.store("k-annual", "answer", first, "scope-1", "How many annual leave days?");
    cache.store("k-sick", "answer", second, "scope-1", "How many sick days?");

    var page = cache.entries("", 0, 10);
    assertThat(page.total()).isEqualTo(2);
    assertThat(page.entries()).extracting(ResponseCache.Entry::question).containsExactlyInAnyOrder("How many annual leave days?", "How many sick days?");
    assertThat(page.entries().get(0).bytes()).isPositive();
    assertThat(cache.entries("sick", 0, 10).total()).isEqualTo(1);
    // every word must be found, in any order, in the question or the answer
    assertThat(cache.entries("days sick", 0, 10).total()).isEqualTo(1);
    assertThat(cache.entries("working leave", 0, 10).entries()).extracting(ResponseCache.Entry::question).containsExactly("How many annual leave days?");
    assertThat(cache.entries("sick vacation", 0, 10).total()).isZero();
    assertThat(cache.entries("100%", 0, 10).total()).isZero();
    assertThat(cache.entries("", 0, 1).entries()).hasSize(1);
    assertThat(cache.stats().sizeBytes()).isPositive();
    assertThat(cache.stats().location()).contains("answer_cache");

    assertThat(cache.remove("k-sick")).isTrue();
    assertThat(cache.remove("k-sick")).isFalse();
    assertThat(cache.removeBySource("doc-a")).isEqualTo(1);
    assertThat(cache.entries("", 0, 10).total()).isZero();
  }

  // ---- cache administration -----------------------------------------------------------------------------------

  @Test
  void onlyAdministratorsSeeChangeAndClearTheCache() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/admin/cache").session(alice)).andExpect(status().isForbidden());
    mvc.perform(delete("/api/admin/cache").session(alice).with(csrf())).andExpect(status().isForbidden());

    MockHttpSession admin = login("admin@test.local");
    mvc.perform(put("/api/admin/cache").session(admin).with(csrf()).contentType(JSON).content("{\"ttlHours\":721}"))
        .andExpect(status().isBadRequest());
    mvc.perform(put("/api/admin/cache").session(admin).with(csrf()).contentType(JSON).content("{\"enabled\":true,\"ttlHours\":6}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.ttlHours").value(6)).andExpect(jsonPath("$.enabled").value(true));
    mvc.perform(put("/api/admin/cache").session(admin).with(csrf()).contentType(JSON).content("{\"ttlHours\":0}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.ttlHours").value(0)); // 0 = always
    cache.store("abc", "answer", Map.of("a", 1));
    mvc.perform(get("/api/admin/cache/entries").session(alice)).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/cache/entries").session(admin)).andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
    mvc.perform(delete("/api/admin/cache").session(admin).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.removed").value(1));
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action IN ('cache.settings','cache.clear')").query(Long.class).single())
        .isEqualTo(3L);
  }

  // ---- library items ------------------------------------------------------------------------------------------

  private static String item(String kind, String title, String body) {
    return "{\"kind\":\"" + kind + "\",\"title\":\"" + title + "\",\"body\":\"" + body + "\",\"mode\":\"synthesis\"}";
  }

  @Test
  void notesAndSavedAnswersWaitInTrashUntilRestoredOrDeletedForGood() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    String id = body(mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"note\",\"title\":\"Plan\",\"body\":\"Plan\",\"content\":\"<p>x</p>\"}")).andExpect(status().isCreated())).path("id").asText();
    // a note that is not in Trash cannot be deleted for good
    mvc.perform(delete("/api/library/items/" + id + "?permanent=true").session(alice).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(delete("/api/library/items/" + id).session(alice).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/library/items?kind=note").session(alice)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/library/items?kind=note&trashed=true").session(alice)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].deletedAt").exists());
    mvc.perform(post("/api/library/items/" + id + "/restore").session(bob).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(post("/api/library/items/" + id + "/restore").session(alice).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/library/items?kind=note").session(alice)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(delete("/api/library/items/" + id).session(alice).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/library/items/" + id + "?permanent=true").session(alice).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/library/items?kind=note&trashed=true").session(alice)).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void dueRemindersBecomeNotificationsOnceAndNoticesArePrivateAndNotRepeated() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    String due = java.time.Instant.now().minusSeconds(30).toString();
    mvc.perform(post("/api/reminders").session(alice).with(csrf()).contentType(JSON)
        .content("{\"title\":\"Call finance\",\"dueAt\":\"" + due + "\",\"noteTitle\":\"Budget\",\"chatId\":\"chat-1\",\"chatTitle\":\"Leave\"}")).andExpect(status().isCreated());
    mvc.perform(post("/api/reminders").session(alice).with(csrf()).contentType(JSON)
        .content("{\"title\":\"Too early\",\"dueAt\":\"2001-01-01T00:00:00Z\"}")).andExpect(status().isBadRequest());
    mvc.perform(get("/api/notifications").session(alice)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].kind").value("reminder")).andExpect(jsonPath("$[0].title").value("Call finance"))
        .andExpect(jsonPath("$[0].meta.noteTitle").value("Budget")).andExpect(jsonPath("$[0].meta.chatId").value("chat-1"));
    mvc.perform(get("/api/notifications").session(alice)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get("/api/notifications").session(bob)).andExpect(jsonPath("$.length()").value(0));

    String first = body(mvc.perform(post("/api/notifications").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"security\",\"title\":\"Finish securing your account\",\"tag\":\"security-setup\"}")).andExpect(status().isCreated())).path("id").asText();
    String again = body(mvc.perform(post("/api/notifications").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"security\",\"title\":\"Finish securing your account\",\"tag\":\"security-setup\"}")).andExpect(status().isOk())).path("id").asText();
    assertThat(again).isEqualTo(first);
    mvc.perform(post("/api/notifications").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"reminder\",\"title\":\"Forged\"}")).andExpect(status().isBadRequest());
    mvc.perform(post("/api/notifications/read").session(alice).with(csrf()).contentType(JSON).content("{\"ids\":[]}")).andExpect(status().isNoContent());
    mvc.perform(get("/api/notifications").session(alice)).andExpect(jsonPath("$[0].readAt").exists());
    mvc.perform(delete("/api/notifications/" + first).session(bob).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(delete("/api/notifications").session(alice).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/notifications").session(alice)).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void notesKeepMarkdownAndHighlightsAndAreEditedWithoutLosingTheSavedAnswer() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String id = body(mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"bookmark\",\"title\":\"Leave\",\"body\":\"How many leave days?\",\"snapshot\":{\"answeredAt\":\"2026-10-23T10:00:00Z\"},"
            + "\"content\":\"- [ ] check policy\",\"highlights\":[\"20 days\"]}"))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.highlights[0]").value("20 days"))).path("id").asText();
    // lists leave the (large) saved answer out; one item can be fetched whole, and only by its owner
    mvc.perform(get("/api/library/items?kind=bookmark").session(alice)).andExpect(jsonPath("$[0].hasSnapshot").value(true))
        .andExpect(jsonPath("$[0].snapshot").doesNotExist());
    mvc.perform(get("/api/library/items/" + id).session(alice)).andExpect(status().isOk()).andExpect(jsonPath("$.snapshot.answeredAt").exists());
    mvc.perform(get("/api/library/items/" + id).session(login("bob@test.local"))).andExpect(status().isNotFound());
    // an edit that sends no snapshot, content or highlights keeps all three
    mvc.perform(put("/api/library/items/" + id).session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"bookmark\",\"title\":\"Leave days\",\"body\":\"How many leave days?\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.content").value("- [ ] check policy"))
        .andExpect(jsonPath("$.highlights[0]").value("20 days")).andExpect(jsonPath("$.snapshot.answeredAt").exists());
    mvc.perform(put("/api/library/items/" + id).session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"bookmark\",\"title\":\"Leave days\",\"body\":\"How many leave days?\",\"content\":\"\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.content").value(""));
    String note = body(mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"note\",\"title\":\"Ideas\",\"body\":\"Ideas\",\"content\":\"# Ideas\\n\\n| a | b |\\n|---|---|\"}"))
        .andExpect(status().isCreated())).path("id").asText();
    mvc.perform(get("/api/library/items?kind=note").session(alice)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"note\",\"title\":\"Bad\",\"body\":\"Bad\",\"highlights\":[1]}")).andExpect(status().isBadRequest());
    mvc.perform(delete("/api/library/items/" + note).session(alice).with(csrf())).andExpect(status().isNoContent());
  }

  @Test
  void bookmarksArePrivateAndTheSameQuestionIsNotSavedTwice() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");

    String id = body(mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content(item("bookmark", "Refund time", "How long do refunds take?")))
        .andExpect(status().isCreated())).path("id").asText();
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content(item("bookmark", "Again", "how long do refunds take?"))).andExpect(status().isOk());

    mvc.perform(get("/api/library/items?kind=bookmark").session(alice)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get("/api/library/items?kind=bookmark").session(bob)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(delete("/api/library/items/" + id).session(bob).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(put("/api/library/items/" + id).session(bob).with(csrf()).contentType(JSON)
        .content(item("bookmark", "Mine now", "x"))).andExpect(status().isNotFound());
    mvc.perform(put("/api/library/items/" + id).session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"bookmark\",\"title\":\"Renamed\",\"body\":\"How long do refunds take?\",\"note\":\"ask finance\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Renamed")).andExpect(jsonPath("$.note").value("ask finance"));
    mvc.perform(delete("/api/library/items/" + id).session(alice).with(csrf())).andExpect(status().isNoContent());
  }

  @Test
  void aBookmarkKeepsTheWholeAnswerAndIsRefreshedWhenBookmarkedAgain() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String first = "{\"kind\":\"bookmark\",\"title\":\"Sick leave\",\"body\":\"How many sick leaves?\",\"mode\":\"synthesis\",\"tone\":\"balanced\","
        + "\"snapshot\":{\"answeredAt\":\"2026-10-22T10:00:00Z\",\"cached\":\"new\",\"modelLabel\":\"Claude\",\"result\":{\"kind\":\"answer\",\"answer\":\"10 days\"}}}";
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON).content(first))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.snapshot.result.answer").value("10 days"))
        .andExpect(jsonPath("$.snapshot.cached").value("new"));
    String second = first.replace("10 days", "12 days").replace("\"new\"", "\"saved\"");
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON).content(second))
        .andExpect(status().isOk()).andExpect(jsonPath("$.snapshot.result.answer").value("12 days"));
    String listed = mvc.perform(get("/api/library/items?kind=bookmark").session(alice)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].preview").value("12 days")).andExpect(jsonPath("$[0].hasSnapshot").value(true))
        .andReturn().getResponse().getContentAsString();
    String savedId = mapper.readTree(listed).path(0).path("id").asText();
    mvc.perform(get("/api/library/items/" + savedId).session(alice)).andExpect(jsonPath("$.snapshot.cached").value("saved"));
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"bookmark\",\"title\":\"x\",\"body\":\"other\",\"snapshot\":\"not an object\"}")).andExpect(status().isBadRequest());
  }

  @Test
  void libraryInputIsValidatedAndAnonymousAccessIsRefused() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/library/items")).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON).content(item("other", "t", "b")))
        .andExpect(status().isBadRequest());
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON).content(item("prompt", " ", "b")))
        .andExpect(status().isBadRequest());
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content(item("prompt", "t", "x".repeat(2001)))).andExpect(status().isBadRequest());
    mvc.perform(get("/api/library/items?kind=nope").session(alice)).andExpect(status().isBadRequest());
    mvc.perform(post("/api/library/items").session(alice).with(csrf()).contentType(JSON)
        .content(item("prompt", "Weekly summary", "Summarise {topic} this week"))).andExpect(status().isCreated());
    mvc.perform(get("/api/library/items?kind=prompt").session(alice)).andExpect(jsonPath("$[0].title").value("Weekly summary"));
  }

  // ---- activity log ---------------------------------------------------------------------------------------------

  @Test
  void clearingTheActivityLogNeedsAdminAndTheTypedWordAndLeavesOneRecord() throws Exception {
    jdbc.sql("INSERT INTO audit_log(actor_id, action) VALUES (:a, 'user.create')").param("a", adminId).update();
    jdbc.sql("INSERT INTO audit_log(actor_id, action) VALUES (:a, 'login.locked')").param("a", adminId).update();
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession admin = login("admin@test.local");

    mvc.perform(delete("/api/admin/audit?confirm=CLEAR").session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(delete("/api/admin/audit").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(delete("/api/admin/audit?confirm=clear").session(admin).with(csrf())).andExpect(status().isBadRequest());
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log").query(Long.class).single()).isGreaterThanOrEqualTo(2L);

    mvc.perform(delete("/api/admin/audit?confirm=CLEAR").session(admin).with(csrf())).andExpect(status().isNoContent());

    assertThat(jdbc.sql("SELECT action FROM audit_log").query(String.class).list()).containsExactly("audit.clear");
  }

  // ---- Trash periods are independent ------------------------------------------------------------------------------

  @Test
  void peopleTrashAndKnowledgeTrashKeepSeparateRetentionPeriods() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/trash").session(admin)).andExpect(jsonPath("$.retentionDays").value(30));

    mvc.perform(put("/api/admin/trash/retention").session(admin).with(csrf()).contentType(JSON).content("{\"retentionDays\":7}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.retentionDays").value(7));
    mvc.perform(get("/api/trash").session(admin)).andExpect(jsonPath("$.retentionDays").value(30));

    mvc.perform(put("/api/trash/retention").session(admin).with(csrf()).contentType(JSON).content("{\"days\":90}")).andExpect(status().isOk());
    mvc.perform(get("/api/admin/trash").session(admin)).andExpect(jsonPath("$.retentionDays").value(7));

    mvc.perform(put("/api/admin/trash/retention").session(admin).with(csrf()).contentType(JSON).content("{\"retentionDays\":0}"))
        .andExpect(status().isBadRequest());
    mvc.perform(put("/api/admin/trash/retention").session(login("alice@test.local")).with(csrf()).contentType(JSON)
        .content("{\"retentionDays\":7}")).andExpect(status().isForbidden());
  }
}
