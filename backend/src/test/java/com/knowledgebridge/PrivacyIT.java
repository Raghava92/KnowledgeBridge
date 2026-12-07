package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.AuditService;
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

/** Personal data export and erase, and the audit chain with its export. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PrivacyIT {
  private static final String JSON = "application/json";
  /** Made fresh for every run, so no password is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired AuditService audit;

  long adminId;
  long aliceId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(SECRET)).param("r", role).query(Long.class).single();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode json(ResultActions r) throws Exception {
    return mapper.readTree(r.andReturn().getResponse().getContentAsString());
  }

  private void aliceHasData() {
    jdbc.sql("INSERT INTO library_items(id, user_id, kind, title, body) VALUES (gen_random_uuid(), :u, 'note', 'My note', 'private words')")
        .param("u", aliceId).update();
    jdbc.sql("INSERT INTO library_items(id, user_id, kind, title, body) VALUES (gen_random_uuid(), :u, 'bookmark', 'A bookmark', 'q')")
        .param("u", aliceId).update();
    jdbc.sql("INSERT INTO reminders(id, user_id, title, due_at) VALUES (gen_random_uuid(), :u, 'Call Bob', now() + interval '1 day')")
        .param("u", aliceId).update();
    jdbc.sql("INSERT INTO notifications(id, user_id, kind, title) VALUES (gen_random_uuid(), :u, 'system', 'Hello')").param("u", aliceId).update();
    jdbc.sql("INSERT INTO usage_events(user_id, kind) VALUES (:u, 'answer')").param("u", aliceId).update();
    jdbc.sql("""
        INSERT INTO chats(id, user_id, body) VALUES (gen_random_uuid(), :u, '{"title":"Leave","turns":[
          {"input":{"question":"How many leave days?"},"response":{"answer":"25 days.","sources":[{"title":"HR handbook"}]}},
          {"deleted":true,"input":{"question":"Removed question"},"response":{"answer":"x"}}]}'::jsonb)""")
        .param("u", aliceId).update();
  }

  @Test
  void exportListsThePersonsOwnDataAndNoSecrets() throws Exception {
    aliceHasData();
    MockHttpSession admin = login("admin@test.local");
    JsonNode data = json(mvc.perform(get("/api/admin/personal-data/" + aliceId).session(admin)));
    assertThat(data.path("person").path("email").asText()).isEqualTo("alice@test.local");
    assertThat(data.path("notes").get(0).path("title").asText()).isEqualTo("My note");
    assertThat(data.path("saved_answers")).hasSize(1);
    assertThat(data.path("reminders")).hasSize(1);
    assertThat(data.path("notifications")).hasSize(1);
    assertThat(data.path("usage_by_month")).hasSize(1);
    JsonNode chat = data.path("chats").get(0);
    assertThat(chat.path("title").asText()).isEqualTo("Leave");
    assertThat(chat.path("questions")).as("deleted questions are left out").hasSize(1);
    assertThat(chat.path("questions").get(0).path("answer").asText()).isEqualTo("25 days.");
    assertThat(chat.path("questions").get(0).path("sources").get(0).asText()).isEqualTo("HR handbook");
    assertThat(data.path("summary").path("chats").asInt()).isEqualTo(1);
    assertThat(data.path("sign_in").has("passkeys")).isTrue();
    assertThat(data.toString()).doesNotContain("password_hash").doesNotContain(SECRET);
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'personal-data.export'").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void eraseNeedsTheEmailAsConfirmationAndRemovesThePersonsContent() throws Exception {
    aliceHasData();
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/personal-data/" + aliceId + "/erase").session(admin).with(csrf()).contentType(JSON).content("{\"confirm\":\"nobody@test.local\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("confirmation-mismatch"));
    assertThat(jdbc.sql("SELECT count(*) FROM library_items WHERE user_id = :u").param("u", aliceId).query(Long.class).single()).isEqualTo(2L);

    mvc.perform(post("/api/admin/personal-data/" + aliceId + "/erase").session(admin).with(csrf()).contentType(JSON).content("{\"confirm\":\"ALICE@test.local\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.deleted.library_items").value(2)).andExpect(jsonPath("$.deleted.reminders").value(1))
        .andExpect(jsonPath("$.deleted.chats").value(1))
        .andExpect(jsonPath("$.deleted.usage_events_detached").value(1));
    for (String table : new String[] {"chats", "library_items", "reminders", "notifications"}) {
      assertThat(jdbc.sql("SELECT count(*) FROM " + table + " WHERE user_id = :u").param("u", aliceId).query(Long.class).single()).as(table).isZero();
    }
    assertThat(jdbc.sql("SELECT count(*) FROM usage_events WHERE user_id IS NULL").query(Long.class).single()).isEqualTo(1L);
    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE id = :u").param("u", aliceId).query(Long.class).single()).as("the account stays").isEqualTo(1L);
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'personal-data.erase'").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void onlyAnAdminCanExportOrErase() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/admin/personal-data/" + adminId).session(alice)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/personal-data/" + adminId + "/erase").session(alice).with(csrf()).contentType(JSON).content("{\"confirm\":\"admin@test.local\"}"))
        .andExpect(status().isForbidden());
  }

  private String document(String classification) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id, classification) VALUES (:i, 'kb-all', 'Doc', 'note', 'x', 'completed', :o, :c)")
        .param("i", id).param("o", adminId).param("c", classification).update();
    return id.toString();
  }

  private UUID folder(String name, UUID parent) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO knowledge_folders(id, parent_id, name) VALUES (:i, :p, :n)").param("i", id).param("p", parent).param("n", name).update();
    return id;
  }

  private void moveTo(String document, UUID folder) {
    jdbc.sql("UPDATE documents SET folder_id = :f WHERE id = :i").param("f", folder).param("i", UUID.fromString(document)).update();
  }

  private String level(String document) {
    return jdbc.sql("SELECT classification FROM documents WHERE id = :i").param("i", UUID.fromString(document)).query(String.class).single();
  }

  @Test
  void aFolderLevelReachesEveryItemInsideItsSubfoldersAndNothingElse() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    UUID hr = folder("HR", null);
    UUID policies = folder("Policies", hr);
    String top = document("internal");
    String inHr = document("internal");
    String inPolicies = document("public");
    moveTo(inHr, hr);
    moveTo(inPolicies, policies);

    mvc.perform(get("/api/admin/data-policy/documents").session(admin))
        .andExpect(jsonPath("$[?(@.id == '" + inPolicies + "')].folderId").value(policies.toString()))
        .andExpect(jsonPath("$[?(@.id == '" + top + "')].folderId").value(org.hamcrest.Matchers.contains((Object) null)));
    mvc.perform(put("/api/admin/data-policy/folders/" + hr).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"confidential\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.updated").value(2));
    assertThat(level(inHr)).isEqualTo("confidential");
    assertThat(level(inPolicies)).isEqualTo("confidential");
    assertThat(level(top)).isEqualTo("internal");

    mvc.perform(put("/api/admin/data-policy/folders/" + hr).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"secret\"}"))
        .andExpect(status().isBadRequest());
    mvc.perform(put("/api/admin/data-policy/folders/" + UUID.randomUUID()).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"public\"}"))
        .andExpect(status().isNotFound());
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'data-policy.folder'").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void anAdminSetsADocumentLevelAndAModelFlagAndEachChangeIsAudited() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = document("internal");
    mvc.perform(put("/api/admin/data-policy/documents/" + id).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"restricted\"}"))
        .andExpect(status().isOk());
    assertThat(jdbc.sql("SELECT classification FROM documents WHERE id = :i").param("i", UUID.fromString(id)).query(String.class).single()).isEqualTo("restricted");
    mvc.perform(put("/api/admin/data-policy/documents/" + id).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"secret\"}"))
        .andExpect(status().isBadRequest());
    mvc.perform(put("/api/admin/data-policy/documents/" + UUID.randomUUID()).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"public\"}"))
        .andExpect(status().isNotFound());
    mvc.perform(get("/api/admin/data-policy/documents").session(admin)).andExpect(jsonPath("$[0].classification").value("restricted"));

    UUID model = UUID.randomUUID();
    jdbc.sql("INSERT INTO models(id, name, provider, purpose, hosting, protocol, endpoint, provider_model) VALUES (:i, 'M', 'p', 'generation', 'api', 'openai', 'https://8.8.8.8', 'm')")
        .param("i", model).update();
    mvc.perform(put("/api/admin/data-policy/models/" + model).session(admin).with(csrf()).contentType(JSON).content("{\"zeroRetention\":true}")).andExpect(status().isOk());
    mvc.perform(get("/api/admin/data-policy/models").session(admin)).andExpect(jsonPath("$[0].zeroRetention").value(true));
    mvc.perform(get("/api/admin/data-policy/people").session(admin)).andExpect(jsonPath("$.length()").value(2));
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action LIKE 'data-policy.%'").query(Long.class).single()).isEqualTo(2L);
    mvc.perform(put("/api/admin/data-policy/documents/" + id).session(login("alice@test.local")).with(csrf()).contentType(JSON).content("{\"classification\":\"public\"}"))
        .andExpect(status().isForbidden());
  }

  @Autowired com.knowledgebridge.query.ResponseCache cache;

  @Test
  void makingADocumentRestrictedRemovesSavedAnswersThatCiteIt() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = document("internal");
    String other = document("internal");
    cache.store("k-cites", "answer", java.util.Map.of("citations", java.util.List.of(java.util.Map.of("sourceId", id))), "scope", "q one");
    cache.store("k-other", "answer", java.util.Map.of("citations", java.util.List.of(java.util.Map.of("sourceId", other))), "scope", "q two");
    mvc.perform(put("/api/admin/data-policy/documents/" + id).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"internal\"}"))
        .andExpect(status().isOk());
    assertThat(cache.get("k-cites")).as("a level that stays open keeps the answer").isPresent();
    mvc.perform(put("/api/admin/data-policy/documents/" + id).session(admin).with(csrf()).contentType(JSON).content("{\"classification\":\"restricted\"}"))
        .andExpect(status().isOk());
    assertThat(cache.get("k-cites")).isEmpty();
    assertThat(cache.get("k-other")).as("answers about other documents stay").isPresent();
    assertThat(jdbc.sql("SELECT detail FROM audit_log WHERE action = 'data-policy.document' ORDER BY id DESC LIMIT 1").query(String.class).single())
        .contains("saved answers removed: 1");
  }

  @Test
  void anUnknownPersonIsNotFound() throws Exception {
    mvc.perform(get("/api/admin/personal-data/987654").session(login("admin@test.local"))).andExpect(status().isNotFound());
  }

  @Test
  void theAuditChainVerifiesAndABrokenRowIsFound() throws Exception {
    audit.record(adminId, "first", "a", "one");
    audit.record(adminId, "second", "b", "two");
    audit.record(adminId, "third", "c", "three");
    assertThat(audit.verifyChain()).isEqualTo(new AuditService.Chain(3, null));

    long second = jdbc.sql("SELECT id FROM audit_log WHERE action = 'second'").query(Long.class).single();
    jdbc.sql("UPDATE audit_log SET detail = 'changed' WHERE id = :i").param("i", second).update();
    assertThat(audit.verifyChain().brokenAt()).isEqualTo(second);
  }

  @Test
  void aRemovedAuditRowBreaksTheChain() throws Exception {
    audit.record(adminId, "first", null, null);
    audit.record(adminId, "second", null, null);
    audit.record(adminId, "third", null, null);
    jdbc.sql("DELETE FROM audit_log WHERE action = 'second'").update();
    assertThat(audit.verifyChain().brokenAt()).isNotNull();
  }
}
