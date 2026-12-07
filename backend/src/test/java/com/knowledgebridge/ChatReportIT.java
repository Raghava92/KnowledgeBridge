package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ChatReportIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  long aliceId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
    user("bob@test.local", "Bob", "USER");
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

  private static String report(String turn, String category, String comment) {
    return "{\"turnId\":\"" + turn + "\",\"requestId\":\"req-1\",\"modelId\":\"model-1\",\"category\":\"" + category
        + "\",\"question\":\"How long do refunds take?\",\"response\":\"Two days.\",\"comment\":\"" + comment + "\"}";
  }

  private String submit(MockHttpSession session, String turn) throws Exception {
    return mapper.readTree(mvc.perform(post("/api/reports").session(session).with(csrf()).contentType(JSON)
        .content(report(turn, "incorrect-answer", "The policy says five days.")))
        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();
  }

  @Test
  void aUserCanReportAnAnswerAndSeesOnlyTheirOwnReports() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    mvc.perform(post("/api/reports").session(alice).with(csrf()).contentType(JSON).content(report("turn-1", "unsupported-citation", "No such quote.")))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("open")).andExpect(jsonPath("$.turnId").value("turn-1"))
        .andExpect(jsonPath("$.requestId").value("req-1")).andExpect(jsonPath("$.modelId").value("model-1"))
        .andExpect(jsonPath("$.submittedBy").value(String.valueOf(aliceId))).andExpect(jsonPath("$.submittedByName").value("Alice"))
        .andExpect(jsonPath("$.resolution").doesNotExist());

    mvc.perform(get("/api/reports").session(alice)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get("/api/reports").session(bob)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/reports").session(login("admin@test.local"))).andExpect(jsonPath("$.length()").value(1));
  }

  @Test
  void reportingTheSameTurnTwiceReturnsTheOpenReport() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String first = submit(alice, "turn-9");
    String second = submit(alice, "turn-9");
    assertThat(second).isEqualTo(first);
    mvc.perform(get("/api/reports").session(alice)).andExpect(jsonPath("$.length()").value(1));
  }

  @Test
  void invalidReportsAreRejected() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String[] bad = {report("t", "made-up", "c"), report("t", "other", " "), report("", "other", "c"),
        report("t", "other", "x".repeat(2001))};
    for (String body : bad) {
      mvc.perform(post("/api/reports").session(alice).with(csrf()).contentType(JSON).content(body)).andExpect(status().isBadRequest());
    }
    mvc.perform(get("/api/reports").session(alice)).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void onlyAdminsReviewAndTheReviewIsRecordedAndAudited() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession admin = login("admin@test.local");
    String id = submit(alice, "turn-2");

    mvc.perform(put("/api/reports/" + id + "/review").session(alice).with(csrf()).contentType(JSON)
        .content("{\"status\":\"dismissed\",\"resolution\":\"mine\"}")).andExpect(status().isForbidden());
    mvc.perform(put("/api/reports/" + id + "/review").session(admin).with(csrf()).contentType(JSON)
            .content("{\"status\":\"confirmed\",\"resolution\":\"The refund page was outdated; fixed.\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("confirmed"))
        .andExpect(jsonPath("$.resolution").value("The refund page was outdated; fixed.")).andExpect(jsonPath("$.reviewedAt").isString())
        .andExpect(jsonPath("$.reviewedBy").isString());
    mvc.perform(get("/api/reports").session(alice)).andExpect(jsonPath("$[0].status").value("confirmed"));
    assertThat(jdbc.sql("SELECT action FROM audit_log WHERE action = 'report.review'").query(String.class).list()).hasSize(1);
  }

  @Test
  void reviewsValidateTheirInput() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession admin = login("admin@test.local");
    String id = submit(alice, "turn-3");
    mvc.perform(put("/api/reports/" + id + "/review").session(admin).with(csrf()).contentType(JSON)
        .content("{\"status\":\"open\",\"resolution\":\"x\"}")).andExpect(status().isBadRequest());
    mvc.perform(put("/api/reports/" + id + "/review").session(admin).with(csrf()).contentType(JSON)
        .content("{\"status\":\"resolved\",\"resolution\":\"\"}")).andExpect(status().isBadRequest());
    mvc.perform(put("/api/reports/00000000-0000-4000-8000-000000000000/review").session(admin).with(csrf()).contentType(JSON)
        .content("{\"status\":\"resolved\",\"resolution\":\"x\"}")).andExpect(status().isNotFound());
  }

  @Test
  void aReportOutlivesItsAuthorAccount() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    submit(alice, "turn-4");
    jdbc.sql("DELETE FROM users WHERE id = :id").param("id", aliceId).update();
    mvc.perform(get("/api/reports").session(login("admin@test.local")))
        .andExpect(jsonPath("$[0].submittedBy").value("deleted")).andExpect(jsonPath("$[0].submittedByName").value("Alice"));
  }

  @Test
  void anonymousCallersAreRejected() throws Exception {
    mvc.perform(get("/api/reports")).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/reports").with(csrf()).contentType(JSON).content(report("t", "other", "c"))).andExpect(status().isUnauthorized());
  }
}
