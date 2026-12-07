package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.knowledge.TrashRetention;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TrashApiIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired TrashRetention retention;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"user@test.local", "Member", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(PASSWORD)).param("r", u[2]).update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private String upload(MockHttpSession admin, String name) throws Exception {
    String body = mvc.perform(multipart("/api/knowledge/workspace")
            .file(new MockMultipartFile("file", name, "text/plain", ("content of " + name).getBytes()))
            .session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String id = mapper.readTree(body).path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("completed"));
    return id;
  }

  private String statusOf(MockHttpSession session, String id) throws Exception {
    return mapper.readTree(mvc.perform(get("/api/knowledge/" + id).session(session)).andReturn().getResponse()
        .getContentAsString()).path("status").asText();
  }

  @Test
  void trashHidesTheDocumentEverywhereAndRemovesItFromGbrain() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "a.txt");

    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());

    // The index pages go in the background, after the request has answered.
    org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(10)).untilAsserted(() ->
        verify(index).deletePage(eq("kb-all"), eq(id), org.mockito.ArgumentMatchers.anyInt(), any(UUID.class)));
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(status().isNotFound());
    mvc.perform(get("/api/knowledge").session(admin)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/trash").session(admin))
        .andExpect(jsonPath("$.retentionDays").value(30))
        .andExpect(jsonPath("$.entries.length()").value(1))
        .andExpect(jsonPath("$.entries[0].id").value(id))
        .andExpect(jsonPath("$.entries[0].files[0].name").value("a.txt"));
  }

  @Test
  void purgeDateIsTrashDatePlusRetention() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "p.txt");
    mvc.perform(put("/api/trash/retention").session(admin).with(csrf()).contentType("application/json").content("{\"days\":7}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.retentionDays").value(7));
    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    var entry = mapper.readTree(mvc.perform(get("/api/trash").session(admin)).andReturn().getResponse().getContentAsString())
        .path("entries").get(0);
    long days = Duration.between(java.time.Instant.parse(entry.path("trashedAt").asText()),
        java.time.Instant.parse(entry.path("purgeAt").asText())).toDays();
    assertThat(days).isEqualTo(7);
  }

  @Test
  void restoreBringsTheDocumentBackAndReindexesIt() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "r.txt");
    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());

    mvc.perform(post("/api/trash/" + id + "/restore").session(admin).with(csrf())).andExpect(status().isNoContent());

    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("completed"));
    verify(index, times(2)).putPage(eq("kb-all"), eq(id), any(String.class), any(UUID.class));
    mvc.perform(get("/api/trash").session(admin)).andExpect(jsonPath("$.entries.length()").value(0));
  }

  @Test
  void permanentDeleteOnlyWorksFromTrashAndRemovesTheRow() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "x.txt");
    mvc.perform(delete("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNotFound());

    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());

    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE id = :id").param("id", UUID.fromString(id)).query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT count(*) FROM document_files WHERE document_id = :id").param("id", UUID.fromString(id)).query(Long.class).single()).isZero();
    mvc.perform(post("/api/trash/" + id + "/restore").session(admin).with(csrf())).andExpect(status().isNotFound());
  }

  @Test
  void emptyTrashNeedsTheLiteralConfirmation() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String a = upload(admin, "e1.txt");
    String b = upload(admin, "e2.txt");
    mvc.perform(post("/api/trash/" + a).session(admin).with(csrf()));
    mvc.perform(post("/api/trash/" + b).session(admin).with(csrf()));

    mvc.perform(delete("/api/trash").param("confirm", "yes").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(get("/api/trash").session(admin)).andExpect(jsonPath("$.entries.length()").value(2));
    mvc.perform(delete("/api/trash").param("confirm", "DELETE").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/trash").session(admin)).andExpect(jsonPath("$.entries.length()").value(0));
  }

  @Test
  void retentionMustBeBetweenOneAndThreeSixtyFiveDays() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    for (String days : new String[] {"0", "366"}) {
      mvc.perform(put("/api/trash/retention").session(admin).with(csrf()).contentType("application/json")
          .content("{\"days\":" + days + "}")).andExpect(status().isBadRequest());
    }
  }

  @Test
  void usersCannotUseTrash() throws Exception {
    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/trash").session(user)).andExpect(status().isForbidden());
    mvc.perform(post("/api/trash/" + UUID.randomUUID()).session(user).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(delete("/api/trash").param("confirm", "DELETE").session(user).with(csrf())).andExpect(status().isForbidden());
  }

  @Test
  void gbrainOutageDuringTrashStillHidesTheDocument() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "o.txt");
    doThrow(new GbrainException("unreachable", true)).when(index)
        .deletePage(any(), any(), org.mockito.ArgumentMatchers.anyInt(), any());

    // Hiding the row is what keeps a trashed item out of answers, so an index outage cannot leave it findable.
    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(status().isNotFound());
    org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(10)).untilAsserted(() ->
        verify(index).deletePage(eq("kb-all"), eq(id), org.mockito.ArgumentMatchers.anyInt(), any(UUID.class)));
  }

  @Test
  void expiredTrashIsPurgedAutomaticallyAndRecentTrashIsKept() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String old = upload(admin, "old.txt");
    String recent = upload(admin, "recent.txt");
    mvc.perform(post("/api/trash/" + old).session(admin).with(csrf()));
    mvc.perform(post("/api/trash/" + recent).session(admin).with(csrf()));
    jdbc.sql("UPDATE documents SET deleted_at = now() - interval '40 days' WHERE id = :id").param("id", UUID.fromString(old)).update();

    assertThat(retention.purgeExpired()).isEqualTo(1);

    mvc.perform(get("/api/trash").session(admin))
        .andExpect(jsonPath("$.entries.length()").value(1)).andExpect(jsonPath("$.entries[0].id").value(recent));
  }

  @Test
  void lockedDocumentsStayInTheAdminRosterWithoutContentAndVanishForUsers() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "l.txt");
    mvc.perform(put("/api/knowledge/" + id + "/lock").session(admin).with(csrf()).contentType("application/json")
        .content("{\"locked\":true}")).andExpect(status().isNoContent());

    mvc.perform(get("/api/knowledge").session(admin))
        .andExpect(jsonPath("$[0].hidden").value(true)).andExpect(jsonPath("$[0].content").value(""));
    mvc.perform(put("/api/knowledge/" + id).session(admin).with(csrf()).contentType("application/json")
        .content("{\"title\":\"t\",\"content\":\"c\"}")).andExpect(status().isBadRequest());

    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/knowledge").session(user)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/knowledge/" + id).session(user)).andExpect(status().isNotFound());

    mvc.perform(put("/api/knowledge/" + id + "/lock").session(admin).with(csrf()).contentType("application/json")
        .content("{\"locked\":false}")).andExpect(status().isNoContent());
    mvc.perform(get("/api/knowledge/" + id).session(user)).andExpect(status().isOk());
  }

  @Test
  void usersCannotLock() throws Exception {
    MockHttpSession user = login("user@test.local");
    mvc.perform(put("/api/knowledge/" + UUID.randomUUID() + "/lock").session(user).with(csrf())
        .contentType("application/json").content("{\"locked\":true}")).andExpect(status().isForbidden());
  }
}
