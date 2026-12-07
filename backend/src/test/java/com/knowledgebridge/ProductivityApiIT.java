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

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ProductivityApiIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  long adminId;
  long aliceId;
  long bobId;
  String open;
  String restricted;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
    bobId = user("bob@test.local", "Bob", "USER");
    open = document("kb-all", "Open policy");
    restricted = document("kb-eng", "Engineering only");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  private String document(String group, String title) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, status, owner_id, markdown) VALUES (:id,:g,:t,'md','completed',:o,'x')")
        .param("id", id).param("g", group).param("t", title).param("o", adminId).update();
    return id.toString();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode json(org.springframework.test.web.servlet.ResultActions r) throws Exception {
    return mapper.readTree(r.andReturn().getResponse().getContentAsString());
  }

  private static final String JSON = "application/json";

  private static String review(String sourceId, long ownerId, boolean markReviewed) {
    return "{\"sourceId\":\"" + sourceId + "\",\"ownerId\":\"" + ownerId + "\",\"dueAt\":\"2030-01-01T00:00:00Z\",\"outdated\":true,\"markReviewed\":" + markReviewed + "}";
  }

  @Test
  void peopleAndSourceInfoRespectReadAccess() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/people").session(alice)).andExpect(jsonPath("$.length()").value(3));
    mvc.perform(get("/api/sources/" + open + "/info").session(alice)).andExpect(jsonPath("$.title").value("Open policy"));
    mvc.perform(get("/api/sources/" + restricted + "/info").session(alice)).andExpect(status().isNotFound());
    mvc.perform(get("/api/sources/nope/info").session(alice)).andExpect(status().isNotFound());
  }

  @Test
  void reviewsAreWrittenByAdminsOrTheAssignedOwnerOnly() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    String body = review(open, aliceId, false);
    mvc.perform(put("/api/reviews").session(bob).with(csrf()).contentType(JSON).content(body)).andExpect(status().isForbidden());
    mvc.perform(put("/api/reviews").session(admin).with(csrf()).contentType(JSON).content(body))
        .andExpect(status().isOk()).andExpect(jsonPath("$.outdated").value(true)).andExpect(jsonPath("$.ownerId").value(String.valueOf(aliceId)));

    mvc.perform(put("/api/reviews").session(alice).with(csrf()).contentType(JSON).content(review(open, aliceId, true)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.outdated").value(false)).andExpect(jsonPath("$.reviewedBy").value("Alice"))
        .andExpect(jsonPath("$.lastReviewedAt").isString());
    mvc.perform(put("/api/reviews").session(alice).with(csrf()).contentType(JSON).content(review(open, bobId, false)))
        .andExpect(status().isForbidden());
    mvc.perform(put("/api/reviews").session(admin).with(csrf()).contentType(JSON).content(review(restricted, aliceId, false)))
        .andExpect(status().isOk());
    mvc.perform(get("/api/reviews").session(bob)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get("/api/reviews").session(admin)).andExpect(jsonPath("$.length()").value(2));
  }

  @Test
  void requestsAreVisibleToTheirPeopleAndResolvedWithAReadableSource() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    String id = json(mvc.perform(post("/api/requests").session(alice).with(csrf()).contentType(JSON)
        .content("{\"question\":\"Where is the VPN guide?\",\"context\":\"\",\"assigneeId\":\"" + bobId + "\"}")).andExpect(status().isCreated()))
        .path("id").asText();

    mvc.perform(get("/api/requests").session(alice)).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].createdBy").value(String.valueOf(aliceId)));
    mvc.perform(get("/api/requests").session(bob)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get("/api/requests").session(admin)).andExpect(jsonPath("$.length()").value(1));
    String update = "{\"status\":\"resolved\",\"resolutionSourceId\":\"" + open + "\"}";
    mvc.perform(put("/api/requests/" + id).session(alice).with(csrf()).contentType(JSON).content(update)).andExpect(status().isForbidden());
    mvc.perform(put("/api/requests/" + id).session(bob).with(csrf()).contentType(JSON).content("{\"status\":\"resolved\"}")).andExpect(status().isBadRequest());
    mvc.perform(put("/api/requests/" + id).session(bob).with(csrf()).contentType(JSON)
        .content("{\"status\":\"resolved\",\"resolutionSourceId\":\"" + restricted + "\"}")).andExpect(status().isNotFound());
    mvc.perform(put("/api/requests/" + id).session(bob).with(csrf()).contentType(JSON).content(update))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("resolved")).andExpect(jsonPath("$.resolutionSourceId").value(open));
    mvc.perform(post("/api/requests").session(alice).with(csrf()).contentType(JSON)
        .content("{\"question\":\"q\",\"assigneeId\":\"999999\"}")).andExpect(status().isBadRequest());
  }

  @Test
  void onlyAnAdministratorDeletesARequestAndOthersCannotProbeForIt() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    String id = json(mvc.perform(post("/api/requests").session(alice).with(csrf()).contentType(JSON)
        .content("{\"question\":\"Old demo request\",\"context\":\"\",\"assigneeId\":\"" + bobId + "\"}")).andExpect(status().isCreated()))
        .path("id").asText();

    mvc.perform(delete("/api/requests/" + id).session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(delete("/api/requests/" + id).session(bob).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(delete("/api/requests/" + id).session(admin)).andExpect(status().isForbidden());
    mvc.perform(get("/api/requests").session(admin)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(delete("/api/requests/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/requests").session(admin)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(delete("/api/requests/" + id).session(admin).with(csrf())).andExpect(status().isNotFound());
  }

  @Test
  void integrationsAreAdminConfiguredAndNeverClaimToBeConnected() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    // Administrators see every plugin; people see only those switched on (none yet).
    mvc.perform(get("/api/integrations").session(alice)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$.length()").value(10))
        .andExpect(jsonPath("$[0].status").value("not-connected")).andExpect(jsonPath("$[0].enabled").value(false))
        .andExpect(jsonPath("$[0].lastSyncedAt").value(org.hamcrest.Matchers.nullValue()))
        .andExpect(jsonPath("$[0]", org.hamcrest.Matchers.hasKey("lastSyncedAt")));
    mvc.perform(put("/api/integrations/slack").session(alice).with(csrf()).contentType(JSON)
        .content("{\"scopes\":[],\"syncPolicy\":\"manual\"}")).andExpect(status().isForbidden());
    mvc.perform(put("/api/integrations/slack").session(admin).with(csrf()).contentType(JSON)
            .content("{\"scopes\":[\"#general\"],\"syncPolicy\":\"daily\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.scopes[0]").value("#general")).andExpect(jsonPath("$.syncPolicy").value("daily"));
    mvc.perform(put("/api/integrations/slack/enabled").session(admin).with(csrf()).contentType(JSON).content("{\"enabled\":true}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(true)).andExpect(jsonPath("$.connection.status").value("not-connected"));
    mvc.perform(get("/api/integrations").session(alice)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].provider").value("slack")).andExpect(jsonPath("$[0].connection.status").value("not-connected"));
    mvc.perform(put("/api/integrations/slack").session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":[],\"syncPolicy\":\"weekly\"}")).andExpect(status().isBadRequest());
    mvc.perform(put("/api/integrations/telegram").session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":[],\"syncPolicy\":\"manual\"}")).andExpect(status().isNotFound());
  }

  @Test
  void usageReportsCarryMeasuredRequestsAndPersonalViewsAreScoped() throws Exception {
    jdbc.sql("INSERT INTO usage_events(user_id, kind, model, prompt_tokens, completion_tokens, latency_ms, outcome) VALUES (:u,'synthesis',NULL,100,20,900,'answer')")
        .param("u", aliceId).update();
    jdbc.sql("INSERT INTO usage_events(user_id, kind, latency_ms, outcome) VALUES (:u,'search',40,'search')").param("u", bobId).update();
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");

    JsonNode report = json(mvc.perform(get("/api/usage").session(admin)).andExpect(status().isOk()));
    assertThat(report.path("requests")).hasSize(2);
    JsonNode synth = report.path("requests").findParents("operation").stream().filter(n -> n.path("operation").asText().equals("synthesis")).findFirst().orElseThrow();
    assertThat(synth.path("totalTokens").asLong()).isEqualTo(120);
    assertThat(synth.path("userName").asText()).isEqualTo("Alice");
    JsonNode search = report.path("requests").findParents("operation").stream().filter(n -> n.path("operation").asText().equals("search")).findFirst().orElseThrow();
    assertThat(search.path("totalTokens").isNull()).isTrue();

    mvc.perform(get("/api/usage").session(alice)).andExpect(status().isForbidden());
    mvc.perform(get("/api/usage/employees").session(alice)).andExpect(status().isForbidden());
    mvc.perform(get("/api/usage/self").session(alice)).andExpect(jsonPath("$.ownerId").value(String.valueOf(aliceId)))
        .andExpect(jsonPath("$.requests.length()").value(1));
    mvc.perform(get("/api/usage/employees/" + bobId).session(admin)).andExpect(jsonPath("$.requests.length()").value(1));
    mvc.perform(get("/api/usage/employees/" + bobId).session(alice)).andExpect(status().isForbidden());
    mvc.perform(get("/api/usage/employees/424242").session(admin)).andExpect(status().isNotFound());
  }
}
