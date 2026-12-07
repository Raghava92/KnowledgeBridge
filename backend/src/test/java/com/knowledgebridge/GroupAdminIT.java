package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GroupProvisioner;
import java.nio.charset.StandardCharsets;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Group administration. The host script is never run: GroupProvisioner is mocked. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class GroupAdminIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final String TOKEN = "gbrain_fake_token_for_tests_only_1234";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GroupProvisioner provisioner;

  long adminId;
  long aliceId;
  long bobId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
    bobId = user("bob@test.local", "Bob", "USER");
    when(provisioner.available()).thenReturn(true);
    when(provisioner.create(any())).thenReturn(TOKEN);
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private static String group(String id, String name) {
    return "{\"id\":\"" + id + "\",\"name\":\"" + name + "\",\"description\":\"d\"}";
  }

  private void create(MockHttpSession admin, String id) throws Exception {
    mvc.perform(post("/api/admin/groups").session(admin).with(csrf()).contentType(JSON).content(group(id, "Group " + id)))
        .andExpect(status().isCreated());
  }

  private String document(String groupId, String status, boolean trashed) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, status, owner_id, markdown, deleted_at) VALUES (:id,:g,'Doc','md',:s,:o,'x',"
            + (trashed ? "now()" : "NULL") + ")").param("id", id).param("g", groupId).param("s", status).param("o", adminId).update();
    return id.toString();
  }

  @Test
  void onlyAdminsCanManageGroups() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/admin/groups").session(alice)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/groups").session(alice).with(csrf()).contentType(JSON).content(group("tg-x", "X"))).andExpect(status().isForbidden());
    mvc.perform(delete("/api/admin/groups/kb-eng").session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/groups/capabilities").session(alice)).andExpect(status().isForbidden());
  }

  @Test
  void capabilitiesReportWhetherGroupCreationIsConfigured() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/groups/capabilities").session(admin)).andExpect(jsonPath("$.groupProvisioning").value(true));
    when(provisioner.available()).thenReturn(false);
    mvc.perform(get("/api/admin/groups/capabilities").session(admin)).andExpect(jsonPath("$.groupProvisioning").value(false));
  }

  @Test
  void aCreatedGroupIsProvisionedAndItsTokenIsEncryptedAndNeverReturned() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String body = mvc.perform(post("/api/admin/groups").session(admin).with(csrf()).contentType(JSON).content(group("tg-sales", "Sales")))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.id").value("tg-sales")).andExpect(jsonPath("$.system").value(false))
        .andExpect(jsonPath("$.members").value(0)).andReturn().getResponse().getContentAsString();
    assertThat(body).doesNotContain(TOKEN);
    // The request returns at once; the search source is prepared in the background and the group then turns ready.
    org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(10)).untilAsserted(() ->
        mvc.perform(get("/api/admin/groups").session(admin)).andExpect(jsonPath("$[?(@.id == 'tg-sales')].ready").value(true))
            .andExpect(jsonPath("$[?(@.id == 'tg-sales')].preparing").value(false)));

    String list = mvc.perform(get("/api/admin/groups").session(admin)).andReturn().getResponse().getContentAsString();
    assertThat(list).doesNotContain(TOKEN);
    byte[] stored = jdbc.sql("SELECT token_enc FROM group_tokens WHERE group_id = 'tg-sales'").query((rs, i) -> rs.getBytes(1)).single();
    assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain(TOKEN);
    String audit = mvc.perform(get("/api/admin/audit").session(admin)).andReturn().getResponse().getContentAsString();
    assertThat(audit).contains("group.create").doesNotContain(TOKEN);
  }

  @Test
  void invalidOrConflictingGroupsAreRejectedAndNothingIsProvisioned() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String[][] cases = {
        {group("TG-Upper", "x"), "group-id"}, {group("a", "x"), "group-id"}, {group("tg-a;rm -rf", "x"), "group-id"},
        {group("kb-all", "x"), "group-exists"}, {group("kb-eng", "x"), "group-exists"}, {group("tg-ok", " "), "name"},
    };
    for (String[] c : cases) {
      mvc.perform(post("/api/admin/groups").session(admin).with(csrf()).contentType(JSON).content(c[0]))
          .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value(c[1]));
    }
    verify(provisioner, never()).create(any());
  }

  @Test
  void whenProvisioningIsUnavailableOrFailsTheGroupIsCreatedButNotReady() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    when(provisioner.available()).thenReturn(false);
    mvc.perform(post("/api/admin/groups").session(admin).with(csrf()).contentType(JSON).content(group("tg-a", "A")))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.ready").value(false));

    when(provisioner.available()).thenReturn(true);
    when(provisioner.create("tg-b")).thenThrow(new GroupProvisioner.ProvisioningFailed("boom"));
    mvc.perform(post("/api/admin/groups").session(admin).with(csrf()).contentType(JSON).content(group("tg-b", "B")))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.ready").value(false));
    org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(10)).untilAsserted(() ->
        mvc.perform(get("/api/admin/groups").session(admin)).andExpect(jsonPath("$[?(@.id == 'tg-b')].preparing").value(false)));
    assertThat(jdbc.sql("SELECT count(*) FROM group_tokens WHERE group_id IN ('tg-a','tg-b')").query(Long.class).single()).isZero();

    // A group that never got a search source is deleted without asking the search index to remove one.
    mvc.perform(delete("/api/admin/groups/tg-b").param("confirm", "tg-b").session(admin).with(csrf())).andExpect(status().isNoContent());
    verify(provisioner, never()).remove("tg-b");
    assertThat(jdbc.sql("SELECT count(*) FROM access_groups WHERE id = 'tg-b'").query(Long.class).single()).isZero();
  }

  @Test
  void groupsCanBeRenamedButTheSystemGroupIsProtected() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    create(admin, "tg-ops");
    mvc.perform(put("/api/admin/groups/tg-ops").session(admin).with(csrf()).contentType(JSON).content(group("tg-ops", "Operations")))
        .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Operations"));
    mvc.perform(put("/api/admin/groups/kb-all").session(admin).with(csrf()).contentType(JSON).content(group("kb-all", "Renamed")))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("system-group"));
    mvc.perform(delete("/api/admin/groups/kb-all").param("confirm", "kb-all").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("system-group"));
    mvc.perform(put("/api/admin/groups/tg-missing").session(admin).with(csrf()).contentType(JSON).content(group("tg-missing", "X")))
        .andExpect(status().isNotFound());
  }

  @Test
  void aGroupWithDocumentsCannotBeDeletedButAnEmptyOneIsRemovedWithItsSource() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    create(admin, "tg-full");
    create(admin, "tg-empty");
    document("tg-full", "completed", false);

    mvc.perform(delete("/api/admin/groups/tg-full").param("confirm", "tg-full").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("group-not-empty"));
    mvc.perform(delete("/api/admin/groups/tg-empty").param("confirm", "wrong").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("confirmation"));
    verify(provisioner, never()).remove(any());

    jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES ('tg-empty', :u)").param("u", aliceId).update();
    mvc.perform(delete("/api/admin/groups/tg-empty").param("confirm", "tg-empty").session(admin).with(csrf())).andExpect(status().isNoContent());

    verify(provisioner).remove("tg-empty");
    assertThat(jdbc.sql("SELECT count(*) FROM access_groups WHERE id = 'tg-empty'").query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT count(*) FROM group_tokens WHERE group_id = 'tg-empty'").query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT count(*) FROM group_members WHERE group_id = 'tg-empty'").query(Long.class).single()).isZero();
  }

  @Test
  void aGroupWithOnlyTrashedDocumentsAlsoCannotBeDeleted() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    create(admin, "tg-bin");
    document("tg-bin", "completed", true);
    mvc.perform(delete("/api/admin/groups/tg-bin").param("confirm", "tg-bin").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("group-not-empty"));
  }

  @Test
  void membershipChangesGrantAndRemoveReadAccessImmediately() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    create(admin, "tg-team");
    String doc = document("tg-team", "completed", false);
    mvc.perform(get("/api/knowledge/" + doc).session(alice)).andExpect(status().isNotFound());

    mvc.perform(put("/api/admin/groups/tg-team/members").session(admin).with(csrf()).contentType(JSON)
            .content("{\"add\":[" + aliceId + "," + bobId + "],\"remove\":[]}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2));
    mvc.perform(get("/api/knowledge/" + doc).session(alice)).andExpect(status().isOk());

    mvc.perform(put("/api/admin/groups/tg-team/members").session(admin).with(csrf()).contentType(JSON)
            .content("{\"add\":[],\"remove\":[" + aliceId + "]}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].email").value("bob@test.local"));
    mvc.perform(get("/api/knowledge/" + doc).session(alice)).andExpect(status().isNotFound());
    mvc.perform(put("/api/admin/groups/tg-team/members").session(admin).with(csrf()).contentType(JSON)
        .content("{\"add\":[99999999],\"remove\":[]}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("unknown-person"));
  }

  @Test
  void theSharedGroupListsEveryoneAndCannotBeEditedByHand() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/groups/kb-all/members").session(admin)).andExpect(jsonPath("$.length()").value(3));
    mvc.perform(put("/api/admin/groups/kb-all/members").session(admin).with(csrf()).contentType(JSON)
        .content("{\"add\":[" + aliceId + "],\"remove\":[]}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("system-group"));
  }

  @Test
  void peopleCanBeMovedFromOneGroupToAnother() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    create(admin, "tg-from");
    create(admin, "tg-to");
    mvc.perform(put("/api/admin/groups/tg-from/members").session(admin).with(csrf()).contentType(JSON)
        .content("{\"add\":[" + aliceId + "," + bobId + "],\"remove\":[]}")).andExpect(status().isOk());

    mvc.perform(post("/api/admin/groups/tg-from/move-members").session(admin).with(csrf()).contentType(JSON)
        .content("{\"to\":\"tg-to\",\"people\":[" + aliceId + "]}")).andExpect(status().isNoContent());

    mvc.perform(get("/api/admin/groups/tg-from/members").session(admin)).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].email").value("bob@test.local"));
    mvc.perform(get("/api/admin/groups/tg-to/members").session(admin)).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].email").value("alice@test.local"));
    mvc.perform(post("/api/admin/groups/tg-from/move-members").session(admin).with(csrf()).contentType(JSON)
        .content("{\"to\":\"tg-from\",\"people\":[" + bobId + "]}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("same-group"));
    mvc.perform(post("/api/admin/groups/tg-from/move-members").session(admin).with(csrf()).contentType(JSON)
        .content("{\"to\":\"tg-to\",\"people\":[]}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("nobody-selected"));
  }

  @Test
  void groupListShowsMemberAndDocumentCounts() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    create(admin, "tg-count");
    jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES ('tg-count', :u)").param("u", aliceId).update();
    document("tg-count", "completed", false);
    document("tg-count", "completed", true);
    mvc.perform(get("/api/admin/groups").session(admin))
        .andExpect(jsonPath("$[?(@.id=='tg-count')].members").value(1))
        .andExpect(jsonPath("$[?(@.id=='tg-count')].documents").value(1))
        .andExpect(jsonPath("$[?(@.id=='tg-count')].trashed").value(1))
        .andExpect(jsonPath("$[?(@.id=='kb-all')].system").value(true));
  }
}
