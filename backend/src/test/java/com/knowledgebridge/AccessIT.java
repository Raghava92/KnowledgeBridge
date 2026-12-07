package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.access.AccessService;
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
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AccessIT {
  // Test-only values for the dedicated test database.
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired AccessService access;
  @Autowired UserRepository users;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    insert("admin@test.local", "Admin", "ADMIN");
    insert("user@test.local", "Member", "USER");
    insert("eng@test.local", "Engineer", "USER");
    long eng = users.findByEmail("eng@test.local").orElseThrow().id();
    jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES ('kb-eng', :u)").param("u", eng).update();
  }

  private void insert(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).update();
  }

  private MockHttpSession login(String email) throws Exception {
    MvcResult result = mvc.perform(post("/api/session/login").with(csrf())
            .contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn();
    return (MockHttpSession) result.getRequest().getSession(false);
  }

  @Test
  void signedOutSessionIsJsonNull() throws Exception {
    mvc.perform(get("/api/session")).andExpect(status().isOk()).andExpect(content().string("null"));
  }

  @Test
  void loginReturnsFrontendUserShapeAndSessionPersists() throws Exception {
    MockHttpSession session = login("user@test.local");
    mvc.perform(get("/api/session").session(session))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.role").value("USER"))
        .andExpect(jsonPath("$.name").value("Member"))
        .andExpect(jsonPath("$.id").isString());
  }

  @Test
  void wrongPasswordIs401() throws Exception {
    mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"user@test.local\",\"password\":\"nope\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void loginWithoutCsrfIsRejected() throws Exception {
    mvc.perform(post("/api/session/login").contentType("application/json")
            .content("{\"email\":\"user@test.local\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isForbidden());
  }

  @Test
  void logoutEndsTheSession() throws Exception {
    MockHttpSession session = login("user@test.local");
    mvc.perform(post("/api/session/logout").session(session).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/knowledge").session(session)).andExpect(status().isUnauthorized());
  }

  @Test
  void anonymousIsUnauthorizedOnProtectedRoutes() throws Exception {
    mvc.perform(get("/api/knowledge")).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/query").with(csrf()).contentType("application/json").content("{}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void userWriteEndpointsAre403() throws Exception {
    MockHttpSession session = login("user@test.local");
    mvc.perform(post("/api/knowledge").session(session).with(csrf()).contentType("application/json").content("{}"))
        .andExpect(status().isForbidden());
    mvc.perform(post("/api/knowledge/workspace").session(session).with(csrf())).andExpect(status().isForbidden());
  }

  @Test
  void adminIsNotBlockedByWriteRule() throws Exception {
    MockHttpSession session = login("admin@test.local");
    int status = mvc.perform(post("/api/knowledge").session(session).with(csrf())
        .contentType("application/json").content("{}")).andReturn().getResponse().getStatus();
    assertThat(status).isNotIn(401, 403);
  }

  @Test
  void permittedSourcesFollowGroupMembership() {
    assertThat(access.permittedSources(users.findByEmail("user@test.local").orElseThrow())).containsExactly("kb-all");
    assertThat(access.permittedSources(users.findByEmail("eng@test.local").orElseThrow()))
        .containsExactlyInAnyOrder("kb-all", "kb-eng");
    assertThat(access.permittedSources(users.findByEmail("admin@test.local").orElseThrow()))
        .containsExactlyInAnyOrder("kb-all", "kb-eng");
  }
}
