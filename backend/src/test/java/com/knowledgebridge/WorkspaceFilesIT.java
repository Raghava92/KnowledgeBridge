package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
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
import com.knowledgebridge.gbrain.GbrainIndex;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.RequestBuilder;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

/** Workspaces: notes plus several files, edited, converted from older items, downloaded, and trimmed in Trash. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkspaceFilesIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    insert("admin@test.local", "Admin", "ADMIN");
    insert("user@test.local", "Member", "USER");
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

  private static MockMultipartFile file(String name, String text) {
    return new MockMultipartFile("files", name, "text/plain", text.getBytes());
  }

  private JsonNode json(String body) throws Exception {
    return mapper.readTree(body);
  }

  private JsonNode create(MockHttpSession admin, String notes, MockMultipartFile... files) throws Exception {
    var request = multipart("/api/knowledge/workspaces");
    for (MockMultipartFile f : files) request.file(f);
    request.param("title", "Handbook").param("notes", notes).session(admin).with(csrf());
    return json(mvc.perform(request).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
  }

  /** A multipart PUT to the workspace endpoint; {@code pairs} are "name=value" form fields (title defaults to Handbook). */
  private RequestBuilder edit(String id, MockHttpSession admin, MockMultipartFile[] files, String... pairs) {
    MockMultipartHttpServletRequestBuilder request = multipart(HttpMethod.PUT, "/api/knowledge/" + id + "/workspace");
    for (MockMultipartFile f : files) request.file(f);
    boolean titled = false;
    for (String pair : pairs) {
      int at = pair.indexOf('=');
      titled |= pair.startsWith("title=");
      request.param(pair.substring(0, at), pair.substring(at + 1));
    }
    if (!titled) request.param("title", "Handbook");
    request.session(admin);
    request.with(csrf());
    return request;
  }

  private static final MockMultipartFile[] NO_FILES = {};

  private String statusOf(MockHttpSession session, String id) throws Exception {
    return json(mvc.perform(get("/api/knowledge/" + id).session(session)).andReturn().getResponse().getContentAsString()).path("status").asText();
  }

  private void awaitCompleted(MockHttpSession session, String id) {
    await().atMost(Duration.ofSeconds(10)).until(() -> statusOf(session, id).equals("completed"));
  }

  @Test
  void aWorkspaceIndexesItsNotesAndEveryFileAsLabelledSections() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "Start here.", file("policy.txt", "Refunds take five days."), file("faq.md", "Shipping is free."));
    String id = created.path("id").asText();
    assertThat(created.path("type").asText()).isEqualTo("note");
    assertThat(created.path("attachments")).hasSize(2);
    awaitCompleted(admin, id);

    ArgumentCaptor<String> pageId = ArgumentCaptor.forClass(String.class);
    ArgumentCaptor<String> page = ArgumentCaptor.forClass(String.class);
    verify(index, atLeastOnce()).putPage(eq("kb-all"), pageId.capture(), page.capture(), any(UUID.class));
    List<String> own = new java.util.ArrayList<>();
    for (int i = 0; i < pageId.getAllValues().size(); i++) {
      if (pageId.getAllValues().get(i).startsWith(id)) own.add(page.getAllValues().get(i));
    }
    // Every section page opens with the item title and, for a file, the file name, so a passage says where it comes from.
    assertThat(String.join("\n", own)).contains("Start here.", "Refunds take five days.", "Shipping is free.");
    assertThat(own).anySatisfy(p -> assertThat(p).contains("policy.txt").contains("Refunds take five days."));
    assertThat(own).anySatisfy(p -> assertThat(p).contains("faq.md").contains("Shipping is free."));
    mvc.perform(get("/api/knowledge/" + id).session(admin))
        .andExpect(jsonPath("$.workspaceNotes").value("Start here."))
        .andExpect(jsonPath("$.attachments[0].name").value("policy.txt"))
        .andExpect(jsonPath("$.attachments[0].status").value("ready"))
        .andExpect(jsonPath("$.fileName").doesNotExist());
  }

  @Test
  void aWorkspaceNeedsNotesOrAFileAndOnlyKnownTypes() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(multipart("/api/knowledge/workspaces").param("title", "Empty").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(multipart("/api/knowledge/workspaces").file(new MockMultipartFile("files", "x.exe", "application/octet-stream", new byte[] {1}))
        .param("title", "Bad").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(multipart("/api/knowledge/workspaces").param("title", "Nope").param("notes", "n").session(login("user@test.local")).with(csrf()))
        .andExpect(status().isForbidden());
    assertThat(jdbc.sql("SELECT count(*) FROM documents").query(Long.class).single()).isZero();
  }

  @Test
  void anUnreadableFileDoesNotBlockTheOthers() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "", new MockMultipartFile("files", "broken.pdf", "application/pdf", "not a pdf".getBytes()), file("ok.txt", "Readable text."));
    String id = created.path("id").asText();
    awaitCompleted(admin, id);
    JsonNode item = json(mvc.perform(get("/api/knowledge/" + id).session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(item.path("attachments").get(0).path("status").asText()).isEqualTo("failed");
    assertThat(item.path("attachments").get(0).path("message").asText()).isEqualTo("corrupt_file");
    assertThat(item.path("attachments").get(1).path("status").asText()).isEqualTo("ready");
    assertThat(item.path("content").asText()).contains("Readable text.").doesNotContain("broken.pdf");
  }

  @Test
  void editingAddsAndRemovesFilesAndChangesNotes() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "v1", file("a.txt", "Alpha"), file("b.txt", "Bravo"));
    String id = created.path("id").asText();
    String aId = created.path("attachments").get(0).path("id").asText();
    awaitCompleted(admin, id);

    mvc.perform(edit(id, admin, new MockMultipartFile[] {file("c.txt", "Charlie")}, "notes=v2", "removeFileIds=" + aId))
        .andExpect(status().isOk()).andExpect(jsonPath("$.workspaceNotes").value("v2")).andExpect(jsonPath("$.attachments.length()").value(2));
    awaitCompleted(admin, id);
    JsonNode item = json(mvc.perform(get("/api/knowledge/" + id).session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(item.path("content").asText()).contains("v2", "Bravo", "Charlie").doesNotContain("Alpha");
    assertThat(item.path("attachments").get(0).path("name").asText()).isEqualTo("b.txt");
    assertThat(item.path("attachments").get(1).path("name").asText()).isEqualTo("c.txt");

    mvc.perform(edit(id, admin, NO_FILES, "notes=v2", "removeFileIds=" + UUID.randomUUID())).andExpect(status().isNotFound());
    mvc.perform(edit(id, admin, NO_FILES, "notes=v2", "removeFileIds=not-an-id")).andExpect(status().isNotFound());
  }

  @Test
  void aWorkspaceCannotBeEmptiedCompletely() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "", file("only.txt", "Only file"));
    String id = created.path("id").asText();
    awaitCompleted(admin, id);
    mvc.perform(edit(id, admin, NO_FILES, "notes=", "removeFileIds=" + created.path("attachments").get(0).path("id").asText()))
        .andExpect(status().isBadRequest());
    assertThat(jdbc.sql("SELECT count(*) FROM document_attachments").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void aSingleFileItemBecomesAWorkspaceAndKeepsItsParsedText() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String body = mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "legacy.txt", "text/plain", "Legacy words.".getBytes()))
        .param("title", "Legacy").session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String id = json(body).path("id").asText();
    awaitCompleted(admin, id);

    // Details only: it stays a single-file item.
    mvc.perform(edit(id, admin, NO_FILES, "title=Renamed", "notes=")).andExpect(status().isOk()).andExpect(jsonPath("$.fileName").value("legacy.txt"));
    awaitCompleted(admin, id);

    mvc.perform(edit(id, admin, new MockMultipartFile[] {file("extra.txt", "Extra words.")}, "notes=Intro"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.fileName").doesNotExist()).andExpect(jsonPath("$.attachments.length()").value(2));
    awaitCompleted(admin, id);
    JsonNode item = json(mvc.perform(get("/api/knowledge/" + id).session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(item.path("content").asText()).contains("Intro", "Legacy words.", "Extra words.");
    assertThat(item.path("attachments").get(0).path("name").asText()).isEqualTo("legacy.txt");
    assertThat(jdbc.sql("SELECT count(*) FROM document_files").query(Long.class).single()).isZero();
  }

  @Test
  void theOriginalFileOfASingleFileItemCanBeRemoved() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String body = mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "legacy.txt", "text/plain", "Legacy words.".getBytes()))
        .param("title", "Legacy").session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String id = json(body).path("id").asText();
    awaitCompleted(admin, id);
    mvc.perform(edit(id, admin, NO_FILES, "notes=Replacement notes", "removeOriginal=true"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.attachments.length()").value(0)).andExpect(jsonPath("$.workspaceNotes").value("Replacement notes"));
    mvc.perform(edit(id, admin, NO_FILES, "notes=x", "removeOriginal=true")).andExpect(status().isBadRequest()); // nothing left to remove
  }

  @Test
  void downloadsFollowThePermissionAndOnlyServeFilesOfThatItem() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "n", file("a.txt", "Alpha"));
    String id = created.path("id").asText();
    String fileId = created.path("attachments").get(0).path("id").asText();
    awaitCompleted(admin, id);
    MockHttpSession member = login("user@test.local");
    mvc.perform(get("/api/knowledge/" + id + "/files/" + fileId).session(admin)).andExpect(status().isOk());
    mvc.perform(get("/api/knowledge/" + id + "/files/" + fileId).session(member)).andExpect(status().isNotFound()); // downloads are off
    mvc.perform(get("/api/knowledge/" + id + "/files/" + UUID.randomUUID()).session(admin)).andExpect(status().isNotFound());
    jdbc.sql("UPDATE documents SET download_allowed = TRUE WHERE id = CAST(:i AS uuid)").param("i", id).update();
    mvc.perform(get("/api/knowledge/" + id + "/files/" + fileId).session(member)).andExpect(status().isOk());
  }

  @Test
  void replacingTheFileOfASingleFileItemReindexesIt() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = json(mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "v1.txt", "text/plain", "First version.".getBytes()))
        .param("title", "Doc").session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();
    awaitCompleted(admin, id);
    mvc.perform(multipart("/api/knowledge/" + id + "/replace").file(new MockMultipartFile("file", "v2.md", "text/markdown", "Second version.".getBytes()))
        .session(admin).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.fileName").value("v2.md")).andExpect(jsonPath("$.type").value("md"));
    await().atMost(Duration.ofSeconds(10)).until(() -> json(mvc.perform(get("/api/knowledge/" + id).session(admin)).andReturn().getResponse().getContentAsString())
        .path("content").asText().contains("Second version."));
    mvc.perform(multipart("/api/knowledge/" + id + "/replace").file(new MockMultipartFile("file", "bad.exe", "x/y", new byte[] {1}))
        .session(admin).with(csrf())).andExpect(status().isBadRequest());
  }

  @Test
  void aSingleFileCanBeDeletedFromAnItemInTrashAndTheRestSurvivesRestore() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "Keep these notes.", file("a.txt", "Alpha"), file("b.txt", "Bravo"));
    String id = created.path("id").asText();
    String aId = created.path("attachments").get(0).path("id").asText();
    awaitCompleted(admin, id);
    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());

    JsonNode trash = json(mvc.perform(get("/api/trash").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(trash.path("entries").get(0).path("files")).hasSize(2);

    mvc.perform(delete("/api/trash/" + id + "/files/" + aId).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/trash/" + id + "/files/" + aId).session(admin).with(csrf())).andExpect(status().isNotFound());
    trash = json(mvc.perform(get("/api/trash").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(trash.path("entries").get(0).path("files")).hasSize(1);
    assertThat(jdbc.sql("SELECT markdown FROM documents WHERE id = CAST(:i AS uuid)").param("i", id).query(String.class).single())
        .contains("Keep these notes.", "Bravo").doesNotContain("Alpha");

    mvc.perform(post("/api/trash/" + id + "/restore").session(admin).with(csrf())).andExpect(status().isNoContent());
    awaitCompleted(admin, id);
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(jsonPath("$.attachments.length()").value(1));
  }

  @Test
  void notesOnlyEditsThroughTheNoteEndpointKeepAWorkspaceIntact() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    JsonNode created = create(admin, "Old notes", file("a.txt", "Alpha"));
    String id = created.path("id").asText();
    awaitCompleted(admin, id);
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/knowledge/" + id).session(admin).with(csrf())
        .contentType("application/json").content("{\"title\":\"Handbook\",\"content\":\"New notes\"}")).andExpect(status().isOk())
        .andExpect(jsonPath("$.workspaceNotes").value("New notes")).andExpect(jsonPath("$.attachments.length()").value(1));
    awaitCompleted(admin, id);
    assertThat(jdbc.sql("SELECT markdown FROM documents WHERE id = CAST(:i AS uuid)").param("i", id).query(String.class).single())
        .contains("New notes", "Alpha");
  }
}
