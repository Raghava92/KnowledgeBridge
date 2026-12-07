package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainClient;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
import java.time.Duration;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Re-indexing from PostgreSQL and the dependency health report. GBrain is mocked. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class OperationsIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;
  @MockitoBean GbrainClient gbrain;

  long adminId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    user("alice@test.local", "Alice", "USER");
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

  private UUID document(String group, String status, boolean trashed) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, status, owner_id, markdown, deleted_at) VALUES (:id,:g,'Doc','note',:s,:o,'body',"
        + (trashed ? "now()" : "NULL") + ")").param("id", id).param("g", group).param("s", status).param("o", adminId).update();
    return id;
  }

  @Test
  void onlyAdminsCanUseOperatorTools() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/admin/health").session(alice)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/reindex").session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/reindex").session(alice)).andExpect(status().isForbidden());
  }

  @Test
  void reindexRebuildsEveryActiveDocumentInItsOwnGroupAndSkipsTrash() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    document("kb-all", "completed", false);
    document("kb-all", "failed", false);
    UUID eng = document("kb-eng", "completed", false);
    document("kb-all", "completed", true);

    mvc.perform(post("/api/admin/reindex").session(admin).with(csrf())).andExpect(status().isAccepted()).andExpect(jsonPath("$.queued").value(3));

    await().atMost(Duration.ofSeconds(15)).until(() -> mapper.readTree(mvc.perform(get("/api/admin/reindex").session(admin))
        .andReturn().getResponse().getContentAsString()).path("completed").asInt() == 3);
    verify(index, times(2)).putPage(eq("kb-all"), any(), any(String.class), any(UUID.class));
    verify(index).putPage(eq("kb-eng"), eq(eng.toString()), any(String.class), any(UUID.class));
    mvc.perform(get("/api/admin/reindex").session(admin)).andExpect(jsonPath("$.total").value(3)).andExpect(jsonPath("$.running").value(false));
    assertThat(jdbc.sql("SELECT action FROM audit_log WHERE action = 'ops.reindex'").query(String.class).list()).hasSize(1);
  }

  @Test
  void reindexRefusesToStartWhileWorkIsStillRunning() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    document("kb-all", "pending", false);
    mvc.perform(post("/api/admin/reindex").session(admin).with(csrf())).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("busy"));
    verify(index, times(0)).putPage(any(), any(), any(), any());
  }

  @Test
  void healthReportsEachDependencyWithoutSecrets() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    when(gbrain.call(eq("kb-all"), eq("whoami"), any())).thenReturn(mapper.createObjectNode());
    when(gbrain.call(eq("kb-eng"), eq("whoami"), any())).thenThrow(new GbrainException("unreachable", true));
    document("kb-all", "completed", false);

    String body = mvc.perform(get("/api/admin/health").session(admin)).andExpect(status().isOk())
        .andExpect(jsonPath("$.database").value(true))
        .andExpect(jsonPath("$.search[?(@.group=='kb-all')].ok").value(true))
        .andExpect(jsonPath("$.search[?(@.group=='kb-eng')].ok").value(false))
        .andExpect(jsonPath("$.search[?(@.group=='kb-eng')].code").value("unreachable"))
        .andExpect(jsonPath("$.documents.completed").value(1))
        .andExpect(jsonPath("$.secretStorage").value(true)).andReturn().getResponse().getContentAsString();
    assertThat(body).doesNotContain("gbrain_").doesNotContain("token").doesNotContain("password");
    assertThat(Map.of("ok", true)).isNotEmpty();
  }
}
