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

/** User administration, immediate effect of access changes, password change and login lockout. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AccessAdminIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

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

  private ResultActions loginAttempt(String email, String password) throws Exception {
    return mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"));
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) loginAttempt(email, PASSWORD).andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode body(ResultActions r) throws Exception {
    return mapper.readTree(r.andReturn().getResponse().getContentAsString());
  }

  private static String create(String email, String role, String groups, String password) {
    return "{\"email\":\"" + email + "\",\"name\":\"New Person\",\"role\":\"" + role + "\",\"groups\":" + groups
        + ",\"password\":\"" + password + "\"}";
  }

  // ---- administration ---------------------------------------------------------------------------------------

  @Test
  void onlyAdminsCanManageUsers() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/admin/users").session(alice)).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/groups").session(alice)).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/audit").session(alice)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/users").session(alice).with(csrf()).contentType(JSON)
        .content(create("x@test.local", "ADMIN", "[]", "A-Good-Long-Passphrase-1!"))).andExpect(status().isForbidden());
  }

  @Test
  void createdUsersCanSignInAndGetTheirGroups() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/users").session(admin).with(csrf()).contentType(JSON)
            .content(create("eng@test.local", "USER", "[\"kb-eng\",\"kb-all\"]", "A-Good-Long-Passphrase-1!")))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.groups[0]").value("kb-eng"))
        .andExpect(jsonPath("$.groups.length()").value(1)).andExpect(jsonPath("$.role").value("USER"));

    loginAttempt("eng@test.local", "A-Good-Long-Passphrase-1!").andExpect(status().isOk());
    mvc.perform(get("/api/admin/users").session(admin)).andExpect(jsonPath("$.length()").value(3));
    mvc.perform(get("/api/admin/groups").session(admin)).andExpect(jsonPath("$.length()").value(2));
  }

  @Test
  void invalidUsersAreRejectedWithAReason() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String[][] cases = {
        {create("not-an-email", "USER", "[]", "A-Good-Long-Passphrase-1!"), "email"},
        {create("alice@test.local", "USER", "[]", "A-Good-Long-Passphrase-1!"), "email-in-use"},
        {create("ALICE@test.local", "USER", "[]", "A-Good-Long-Passphrase-1!"), "email-in-use"},
        {create("new@test.local", "USER", "[]", "short"), "too-short"},
        {create("new@test.local", "OWNER", "[]", "A-Good-Long-Passphrase-1!"), "role"},
        {create("new@test.local", "USER", "[\"kb-secret\"]", "A-Good-Long-Passphrase-1!"), "unknown-group"},
    };
    for (String[] c : cases) {
      mvc.perform(post("/api/admin/users").session(admin).with(csrf()).contentType(JSON).content(c[0]))
          .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value(c[1]));
    }
  }

  @Test
  void roleDisableAndGroupChangesApplyOnTheNextRequest() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isOk());

    mvc.perform(put("/api/admin/users/" + aliceId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"name\":\"Alice\",\"role\":\"USER\",\"enabled\":false,\"groups\":[]}")).andExpect(status().isOk());

    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized());

    mvc.perform(put("/api/admin/users/" + aliceId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"name\":\"Alice\",\"role\":\"ADMIN\",\"enabled\":true,\"groups\":[\"kb-eng\"]}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("ADMIN"));
    MockHttpSession promoted = login("alice@test.local");
    mvc.perform(get("/api/admin/users").session(promoted)).andExpect(status().isOk());

    mvc.perform(put("/api/admin/users/" + aliceId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"role\":\"USER\"}")).andExpect(status().isOk());
    mvc.perform(get("/api/admin/users").session(promoted)).andExpect(status().isUnauthorized());
  }

  @Test
  void theWorkspaceCannotBeLockedOut() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(put("/api/admin/users/" + adminId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"enabled\":false}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("cannot-change-own-access"));
    mvc.perform(put("/api/admin/users/" + adminId).session(admin).with(csrf()).contentType(JSON)
        .content("{\"role\":\"USER\"}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("cannot-change-own-access"));

    long second = user("second@test.local", "Second", "ADMIN");
    MockHttpSession secondSession = login("second@test.local");
    mvc.perform(put("/api/admin/users/" + second).session(admin).with(csrf()).contentType(JSON)
        .content("{\"enabled\":false}")).andExpect(status().isOk());
    mvc.perform(put("/api/admin/users/" + adminId).session(secondSession).with(csrf()).contentType(JSON)
        .content("{\"enabled\":false}")).andExpect(status().isUnauthorized());
  }

  @Test
  void adminPasswordResetEndsTheirSessionsAndEnforcesThePolicy() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");

    mvc.perform(post("/api/admin/users/" + aliceId + "/password").session(admin).with(csrf()).contentType(JSON)
        .content("{\"password\":\"short\"}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("too-short"));
    mvc.perform(post("/api/admin/users/" + aliceId + "/password").session(admin).with(csrf()).contentType(JSON)
        .content("{\"password\":\"A-Brand-New-Passphrase-1!\"}")).andExpect(status().isNoContent());

    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", "A-Brand-New-Passphrase-1!").andExpect(status().isOk());
  }

  // ---- own password and lockout -----------------------------------------------------------------------------

  @Test
  void changingYourOwnPasswordNeedsTheCurrentOneAndSignsYouOut() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(post("/api/session/password").session(alice).with(csrf()).contentType(JSON)
        .content("{\"current\":\"wrong-current-password\",\"next\":\"A-Brand-New-Passphrase-1!\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("current-password-incorrect"));
    mvc.perform(post("/api/session/password").session(alice).with(csrf()).contentType(JSON)
        .content("{\"current\":\"" + PASSWORD + "\",\"next\":\"tooshort\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("too-short"));
    mvc.perform(post("/api/session/password").session(alice).with(csrf()).contentType(JSON)
        .content("{\"current\":\"" + PASSWORD + "\",\"next\":\"Changed-Password-123!\"}")).andExpect(status().isNoContent());

    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", "Changed-Password-123!").andExpect(status().isOk());
  }

  @Test
  void eachWrongPasswordReportsHowManyAttemptsAreLeft() throws Exception {
    for (int left = 4; left >= 1; left--) {
      loginAttempt("alice@test.local", "wrong-password").andExpect(status().isUnauthorized())
          .andExpect(jsonPath("$.code").value("unauthenticated")).andExpect(jsonPath("$.attemptsLeft").value(left));
    }
    loginAttempt("alice@test.local", "wrong-password").andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("locked")).andExpect(jsonPath("$.attemptsLeft").doesNotExist());
  }

  @Test
  void aLockedUserStaysLockedForTheRightPasswordUntilAnAdminUnlocks() throws Exception {
    for (int i = 0; i < 5; i++) loginAttempt("alice@test.local", "wrong-password-" + i);

    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("locked"));
    jdbc.sql("UPDATE login_attempts SET last_failure = now() - interval '3 days'").update(); // time alone never unlocks a USER
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("locked"));

    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/users").session(admin)).andExpect(jsonPath("$[?(@.email=='alice@test.local')].locked").value(true));
    mvc.perform(post("/api/admin/users/" + aliceId + "/unlock").session(admin).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.locked").value(false));
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isOk());
  }

  @Test
  void anAdminLockExpiresSoTheWorkspaceCannotBeLockedOut() throws Exception {
    for (int i = 0; i < 5; i++) loginAttempt("admin@test.local", "wrong-password-" + i);
    loginAttempt("admin@test.local", PASSWORD).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("locked"));

    jdbc.sql("UPDATE login_attempts SET locked_until = now() - interval '1 minute' WHERE email = 'admin@test.local'").update();

    loginAttempt("admin@test.local", PASSWORD).andExpect(status().isOk());
  }

  @Test
  void aSuccessfulLoginClearsEarlierFailures() throws Exception {
    for (int i = 0; i < 4; i++) loginAttempt("alice@test.local", "wrong-password-" + i).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isOk());
    loginAttempt("alice@test.local", "wrong-again").andExpect(jsonPath("$.attemptsLeft").value(4));
  }

  @Test
  void unknownAddressesBehaveExactlyLikeRealOnes() throws Exception {
    for (int left = 4; left >= 1; left--) {
      loginAttempt("nobody@test.local", "whatever-password").andExpect(status().isUnauthorized())
          .andExpect(jsonPath("$.attemptsLeft").value(left));
    }
    loginAttempt("nobody@test.local", "whatever-password").andExpect(jsonPath("$.code").value("locked"));
    loginAttempt("NOBODY@test.local", "whatever-password").andExpect(jsonPath("$.code").value("locked")); // case-insensitive
  }

  @Test
  void aDisabledAccountIsIndistinguishableFromAWrongPassword() throws Exception {
    jdbc.sql("UPDATE users SET enabled = false WHERE id = :id").param("id", aliceId).update();
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.attemptsLeft").value(4));
  }

  @Test
  void signInRecordsTheLastLoginTime() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/users").session(admin)).andExpect(jsonPath("$[?(@.email=='alice@test.local')].lastLoginAt").value(org.hamcrest.Matchers.empty()));
    login("alice@test.local");
    mvc.perform(get("/api/admin/users").session(admin)).andExpect(jsonPath("$[?(@.email=='alice@test.local')].lastLoginAt").isNotEmpty());
  }

  // ---- delete and sign out ----------------------------------------------------------------------------------

  @Test
  void signOutEverywhereEndsTheSessionsButKeepsTheAccount() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(post("/api/admin/users/" + aliceId + "/sign-out").session(admin).with(csrf())).andExpect(status().isOk());
    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isUnauthorized());
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isOk());
  }

  @Test
  void deletingAPersonNeedsTheExactEmailAndMovesTheirContentToTheAdmin() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, status, owner_id, markdown) VALUES (gen_random_uuid(), 'kb-all', 'Alice doc', 'md', 'completed', :o, 'x')")
        .param("o", aliceId).update();

    mvc.perform(delete("/api/admin/users/" + aliceId).param("confirm", "wrong@test.local").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("confirmation"));
    mvc.perform(delete("/api/admin/users/" + aliceId).param("confirm", "ALICE@test.local").session(admin).with(csrf()))
        .andExpect(status().isNoContent());

    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE id = :id").param("id", aliceId).query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT owner_id FROM documents WHERE title = 'Alice doc'").query(Long.class).single()).isEqualTo(adminId);
    loginAttempt("alice@test.local", PASSWORD).andExpect(status().isUnauthorized());
  }

  @Test
  void youCannotDeleteYourselfOrTheLastAdmin() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(delete("/api/admin/users/" + adminId).param("confirm", "admin@test.local").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("cannot-delete-yourself"));
  }

  // ---- audit ------------------------------------------------------------------------------------------------

  @Test
  void securityRelevantActionsAreAuditedWithoutSecrets() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/users").session(admin).with(csrf()).contentType(JSON)
        .content(create("audited@test.local", "USER", "[]", "A-Secret-Passphrase-Value-3!"))).andExpect(status().isCreated());
    mvc.perform(post("/api/admin/users/" + aliceId + "/password").session(admin).with(csrf()).contentType(JSON)
        .content("{\"password\":\"Another-Secret-Passphrase-2!\"}")).andExpect(status().isNoContent());

    String audit = mvc.perform(get("/api/admin/audit").session(admin)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(audit).contains("user.create").contains("user.password-reset").contains("audited@test.local");
    assertThat(audit).doesNotContain("A-Secret-Passphrase-Value-3!").doesNotContain("Another-Secret-Passphrase-2!");
  }
}
