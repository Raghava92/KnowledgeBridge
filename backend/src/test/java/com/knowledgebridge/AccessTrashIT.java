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
import com.knowledgebridge.access.AccessAdminService;
import com.knowledgebridge.access.GroupAdminService;
import com.knowledgebridge.auth.UserRepository;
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

/** Trash for people and groups: nothing is lost, access stops at once, restore is lossless, deletion is explicit or timed. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AccessTrashIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired UserRepository users;
  @Autowired AccessAdminService people;
  @Autowired GroupAdminService groups;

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
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  private ResultActions loginAttempt(String email) throws Exception {
    return mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"));
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) loginAttempt(email).andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode json(ResultActions r) throws Exception {
    return mapper.readTree(r.andReturn().getResponse().getContentAsString());
  }

  private void group(String id, String name, long... members) {
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES (:i, :n)").param("i", id).param("n", name).update();
    for (long member : members) {
      jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES (:g, :u)").param("g", id).param("u", member).update();
    }
  }

  // ---- people ----------------------------------------------------------------------------------------------------

  @Test
  void aTrashedPersonLosesAccessAtOnceAndAppearsOnlyInTrash() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/session").session(alice)).andExpect(jsonPath("$.name").value("Alice"));

    mvc.perform(post("/api/admin/users/" + aliceId + "/trash").session(admin).with(csrf())).andExpect(status().isNoContent());

    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local").andExpect(status().isUnauthorized());
    JsonNode active = json(mvc.perform(get("/api/admin/users").session(admin)));
    assertThat(active).hasSize(1);
    JsonNode trash = json(mvc.perform(get("/api/admin/trash").session(admin)));
    assertThat(trash.path("retentionDays").asInt()).isEqualTo(30);
    assertThat(trash.path("people").get(0).path("email").asText()).isEqualTo("alice@test.local");
    assertThat(trash.path("people").get(0).path("purgeAt").asText()).isNotBlank();
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'user.trash'").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void theEmailStaysReservedAndATrashedPersonCannotBeEdited() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/users/" + aliceId + "/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(post("/api/admin/users").session(admin).with(csrf()).contentType(JSON)
        .content("{\"email\":\"alice@test.local\",\"name\":\"Other\",\"role\":\"USER\",\"groups\":[],\"password\":\"a-good-long-passphrase\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("email-in-use"));
    mvc.perform(put("/api/admin/users/" + aliceId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"name\":\"X\",\"role\":\"USER\",\"enabled\":true,\"groups\":[]}")).andExpect(status().isNotFound());
    mvc.perform(post("/api/admin/users/" + aliceId + "/password").session(admin).with(csrf()).contentType(JSON)
        .content("{\"password\":\"a-good-long-passphrase\"}")).andExpect(status().isNotFound());
  }

  @Test
  void restoringKeepsGroupsAndRoleAndLetsThemSignInAgain() throws Exception {
    group("tg-eng", "Eng", aliceId);
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/users/" + aliceId + "/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(post("/api/admin/users/" + aliceId + "/restore").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.groups[0]").value("tg-eng")).andExpect(jsonPath("$.enabled").value(true));
    login("alice@test.local");
    mvc.perform(post("/api/admin/users/" + aliceId + "/restore").session(admin).with(csrf())).andExpect(status().isNotFound()); // not in Trash any more
  }

  @Test
  void nobodyCanTrashThemselves() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/users/" + adminId + "/trash").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("cannot-delete-yourself"));
  }

  @Test
  void onlyAdminsUseTrash() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/admin/trash").session(alice)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/users/" + adminId + "/trash").session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/groups/kb-eng/trash").session(alice).with(csrf())).andExpect(status().isForbidden());
  }

  @Test
  void permanentDeleteFromTrashNeedsTheEmailAndHandsContentToTheAdministrator() throws Exception {
    java.util.UUID doc = java.util.UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id) VALUES (:i, 'kb-all', 'T', 'note', 'x', 'completed', :o)")
        .param("i", doc).param("o", aliceId).update();
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/users/" + aliceId + "/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/admin/users/" + aliceId).param("confirm", "wrong@test.local").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(delete("/api/admin/users/" + aliceId).param("confirm", "ALICE@test.local").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(users.findByEmail("alice@test.local")).isEmpty();
    assertThat(jdbc.sql("SELECT owner_id FROM documents WHERE id = :i").param("i", doc).query(Long.class).single()).isEqualTo(adminId);
    assertThat(json(mvc.perform(get("/api/admin/trash").session(admin))).path("people")).isEmpty();
  }

  @Test
  void expiredPeopleAreDeletedAutomaticallyAndRecentOnesAreKept() throws Exception {
    long bob = user("bob@test.local", "Bob", "USER");
    java.util.UUID doc = java.util.UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id) VALUES (:i, 'kb-all', 'T', 'note', 'x', 'completed', :o)")
        .param("i", doc).param("o", aliceId).update();
    jdbc.sql("UPDATE users SET deleted_at = now() - interval '40 days' WHERE id = :id").param("id", aliceId).update();
    jdbc.sql("UPDATE users SET deleted_at = now() - interval '2 days' WHERE id = :id").param("id", bob).update();
    assertThat(people.purgeExpired(30)).isEqualTo(1);
    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE id = :id").param("id", aliceId).query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE id = :id").param("id", bob).query(Long.class).single()).isEqualTo(1L);
    assertThat(jdbc.sql("SELECT owner_id FROM documents WHERE id = :i").param("i", doc).query(Long.class).single()).isEqualTo(adminId);
  }

  // ---- groups ----------------------------------------------------------------------------------------------------

  @Test
  void aTrashedGroupGrantsNothingAndRestoreBringsBackItsPeople() throws Exception {
    group("tg-ops", "Ops", aliceId);
    MockHttpSession admin = login("admin@test.local");
    assertThat(users.groupsOf(aliceId)).containsExactly("tg-ops");

    mvc.perform(post("/api/admin/groups/tg-ops/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(users.groupsOf(aliceId)).isEmpty();
    assertThat(json(mvc.perform(get("/api/admin/groups").session(admin))).findValuesAsString("id")).doesNotContain("tg-ops");
    JsonNode trash = json(mvc.perform(get("/api/admin/trash").session(admin)));
    assertThat(trash.path("groups").get(0).path("id").asText()).isEqualTo("tg-ops");
    assertThat(trash.path("groups").get(0).path("purgeable").asBoolean()).isTrue();
    mvc.perform(put("/api/admin/groups/tg-ops/members").session(admin).with(csrf()).contentType(JSON).content("{\"add\":[" + adminId + "],\"remove\":[]}"))
        .andExpect(status().isNotFound());

    mvc.perform(post("/api/admin/groups/tg-ops/restore").session(admin).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.members").value(1));
    assertThat(users.groupsOf(aliceId)).containsExactly("tg-ops");
  }

  @Test
  void editingAPersonKeepsMembershipsOfGroupsInTrash() throws Exception {
    group("tg-ops", "Ops", aliceId);
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/groups/tg-ops/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(put("/api/admin/users/" + aliceId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"name\":\"Alice B\",\"role\":\"USER\",\"enabled\":true,\"groups\":[\"kb-eng\"]}")).andExpect(status().isOk());
    mvc.perform(post("/api/admin/groups/tg-ops/restore").session(admin).with(csrf())).andExpect(status().isOk());
    assertThat(users.groupsOf(aliceId)).containsExactlyInAnyOrder("tg-ops", "kb-eng");
  }

  @Test
  void theSharedGroupCannotBeTrashedAndANonEmptyTrashedGroupCannotBeDeleted() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/groups/kb-all/trash").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("system-group"));
    group("tg-full", "Full");
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id) VALUES (gen_random_uuid(), 'tg-full', 'T', 'note', 'x', 'completed', :o)")
        .param("o", adminId).update();
    mvc.perform(post("/api/admin/groups/tg-full/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(json(mvc.perform(get("/api/admin/trash").session(admin))).path("groups").get(0).path("purgeable").asBoolean()).isFalse();
    mvc.perform(delete("/api/admin/groups/tg-full").param("confirm", "tg-full").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("group-not-empty"));
  }

  @Test
  void anEmptyGroupIsDeletedFromTrashAfterTypingItsIdentifier() throws Exception {
    group("tg-gone", "Gone", aliceId);
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/groups/tg-gone/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/admin/groups/tg-gone").param("confirm", "nope").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("confirmation"));
    mvc.perform(delete("/api/admin/groups/tg-gone").param("confirm", "tg-gone").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(jdbc.sql("SELECT count(*) FROM access_groups WHERE id = 'tg-gone'").query(Long.class).single()).isZero();
  }

  @Test
  void expiredEmptyGroupsAreDeletedButGroupsWithKnowledgeNever() {
    group("tg-old", "Old");
    group("tg-busy", "Busy");
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id) VALUES (gen_random_uuid(), 'tg-busy', 'T', 'note', 'x', 'completed', :o)")
        .param("o", adminId).update();
    jdbc.sql("UPDATE access_groups SET deleted_at = now() - interval '60 days' WHERE id IN ('tg-old', 'tg-busy')").update();
    assertThat(groups.purgeExpired(30)).isEqualTo(1);
    assertThat(jdbc.sql("SELECT id FROM access_groups WHERE id LIKE 'tg-%'").query(String.class).list()).containsExactly("tg-busy");
  }
}
