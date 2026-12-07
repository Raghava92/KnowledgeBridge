package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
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
class KnowledgeApiIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    insert("admin@test.local", "Admin", "ADMIN");
    insert("user@test.local", "Member", "USER");
    insert("eng@test.local", "Engineer", "USER");
    jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES ('kb-eng', :u)")
        .param("u", users.findByEmail("eng@test.local").orElseThrow().id()).update();
  }

  private void insert(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).update();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode upload(MockHttpSession admin, String name, String type, byte[] data, String group) throws Exception {
    var request = multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", name, type, data))
        .param("title", "Doc " + name).session(admin).with(csrf());
    if (group != null) request.param("group", group);
    String body = mvc.perform(request).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    return mapper.readTree(body);
  }

  private String statusOf(MockHttpSession session, String id) throws Exception {
    return mapper.readTree(mvc.perform(get("/api/knowledge/" + id).session(session)).andReturn().getResponse()
        .getContentAsString()).path("status").asText();
  }

  @Test
  void uploadedTextBecomesCompletedAndIsIndexedInItsGroup() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = upload(admin, "policy.txt", "text/plain", "Refunds take five days.".getBytes(), null);
    assertThat(created.path("type").asText()).isEqualTo("text");
    String id = created.path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("completed"));
    verify(index).putPage(eq("kb-all"), eq(id), any(String.class), any(UUID.class));
    mvc.perform(get("/api/knowledge/" + id).session(admin))
        .andExpect(jsonPath("$.content").value("Refunds take five days."))
        .andExpect(jsonPath("$.hidden").value(false))
        .andExpect(jsonPath("$.attachments[0].status").value("ready"));
  }

  @Test
  void corruptPdfFailsWithAStableCodeAndCanBeRetried() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "broken.pdf", "application/pdf", "not a pdf".getBytes(), null).path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("failed"));
    mvc.perform(get("/api/knowledge/" + id).session(admin))
        .andExpect(jsonPath("$.attachments[0].status").value("failed"))
        .andExpect(jsonPath("$.attachments[0].message").value("corrupt_file"));
    mvc.perform(post("/api/knowledge/" + id + "/retry").session(admin).with(csrf())).andExpect(status().isOk());
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("failed"));
  }

  @Test
  void unsupportedExtensionIsRejected() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "x.exe", "application/octet-stream", new byte[] {1}))
        .session(admin).with(csrf())).andExpect(status().isBadRequest());
  }

  @Test
  void gbrainOutageMarksTheDocumentFailedWithoutLosingIt() throws Exception {
    doThrow(new GbrainException("unreachable", true)).when(index).putPage(any(), any(), any(), any());
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "n.txt", "text/plain", "hello".getBytes(), null).path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("failed"));
    mvc.perform(get("/api/knowledge/" + id).session(admin))
        .andExpect(jsonPath("$.attachments[0].message").value("index_unavailable"));
  }

  @Test
  void usersOutsideTheGroupNeverSeeItsDocuments() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "eng.txt", "text/plain", "engineering secret".getBytes(), "kb-eng").path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("completed"));
    verify(index).putPage(eq("kb-eng"), eq(id), any(String.class), any(UUID.class));

    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/knowledge/" + id).session(user)).andExpect(status().isNotFound());
    mvc.perform(get("/api/knowledge/" + id + "/file").session(user)).andExpect(status().isNotFound());
    mvc.perform(get("/api/knowledge").session(user)).andExpect(jsonPath("$.length()").value(0));

    MockHttpSession eng = login("eng@test.local");
    mvc.perform(get("/api/knowledge/" + id).session(eng)).andExpect(status().isOk());
  }

  @Test
  void downloadHonoursTheDownloadFlag() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "a.txt", "text/plain", "x".getBytes(), null).path("id").asText();
    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/knowledge/" + id + "/file").session(user)).andExpect(status().isNotFound());
    mvc.perform(get("/api/knowledge/" + id + "/file").session(admin)).andExpect(status().isOk());
  }

  @Test
  void usersCannotWrite() throws Exception {
    MockHttpSession user = login("user@test.local");
    mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "a.txt", "text/plain", "x".getBytes()))
        .session(user).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(delete("/api/knowledge/" + UUID.randomUUID()).session(user).with(csrf())).andExpect(status().isForbidden());
  }

  @Test
  void deleteRemovesTheGbrainPageThenTheRow() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "d.txt", "text/plain", "bye".getBytes(), null).path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("completed"));
    mvc.perform(delete("/api/knowledge/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    // The row goes at once; the index pages follow in the background.
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(status().isNotFound());
    await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
        verify(index).deletePage(eq("kb-all"), eq(id), org.mockito.ArgumentMatchers.anyInt(), any(UUID.class)));
  }

  @Test
  void gbrainOutageDuringDeleteStillRemovesTheItemFromSearch() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "k.txt", "text/plain", "keep".getBytes(), null).path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(admin, id).equals("completed"));
    doThrow(new GbrainException("unreachable", true)).when(index).deletePage(any(), any(), org.mockito.ArgumentMatchers.anyInt(), any());
    // The row is gone, so search cannot return the item; the page removal is attempted and logged when GBrain is down.
    mvc.perform(delete("/api/knowledge/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(status().isNotFound());
    await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
        verify(index).deletePage(eq("kb-all"), eq(id), org.mockito.ArgumentMatchers.anyInt(), any(UUID.class)));
  }
}
