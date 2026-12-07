package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Entity tags (stored, indexed, searched) and moving a document between groups. GBrain is mocked. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class EntitiesAndMoveIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final String ANA = "{\"name\":\"Ana Silva\",\"kind\":\"person\",\"email\":\"ana@example.com\",\"aliases\":[\"Ana S.\"],\"teams\":[\"Platform\"]}";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;

  long adminId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    user("alice@test.local", "Alice", "USER");
    when(index.query(any(), any(), anyInt())).thenReturn(List.of());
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

  private String note(MockHttpSession admin, String title, String group, String entitiesJson) throws Exception {
    String body = "{\"title\":\"" + title + "\",\"content\":\"Body of " + title + "\"" + (group == null ? "" : ",\"group\":\"" + group + "\"")
        + (entitiesJson == null ? "" : ",\"entities\":" + entitiesJson) + "}";
    return mapper.readTree(mvc.perform(post("/api/knowledge").session(admin).with(csrf()).contentType(JSON).content(body))
        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();
  }

  private String statusOf(MockHttpSession session, String id) throws Exception {
    return mapper.readTree(mvc.perform(get("/api/knowledge/" + id).session(session)).andReturn().getResponse().getContentAsString()).path("status").asText();
  }

  private String indexed(MockHttpSession admin, String id) {
    await().atMost(Duration.ofSeconds(10)).until(() -> "completed".equals(statusOf(admin, id)));
    return id;
  }

  // ---- entities ----------------------------------------------------------------------------------------------

  @Test
  void tagsRoundTripAndAreWrittenIntoTheIndexedPage() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = indexed(admin, note(admin, "Platform handbook", null, "[" + ANA + "]"));

    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(jsonPath("$.entities[0].name").value("Ana Silva"))
        .andExpect(jsonPath("$.entities[0].kind").value("person")).andExpect(jsonPath("$.entities[0].aliases[0]").value("Ana S."))
        .andExpect(jsonPath("$.accessGroup").value("kb-all"));
    ArgumentCaptor<String> content = ArgumentCaptor.forClass(String.class);
    verify(index).putPage(eq("kb-all"), eq(id), content.capture(), any(UUID.class));
    assertThat(content.getValue()).contains("## Entities").contains("Ana Silva (person)").contains("ana@example.com").contains("Ana S.").contains("Platform");
  }

  @Test
  void uploadsAcceptTagsAsAJsonPart() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String body = mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "a.txt", "text/plain", "hello".getBytes()))
        .param("entities", "[" + ANA + "]").session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    assertThat(mapper.readTree(body).path("entities").get(0).path("name").asText()).isEqualTo("Ana Silva");
  }

  @Test
  void invalidTagsAreRejected() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String[] bad = {"[{\"name\":\"X\",\"kind\":\"company\"}]", "[{\"name\":\"\",\"kind\":\"person\"}]",
        "[{\"name\":\"X\",\"kind\":\"person\",\"email\":\"not-an-email\"}]"};
    for (String entities : bad) {
      mvc.perform(post("/api/knowledge").session(admin).with(csrf()).contentType(JSON)
          .content("{\"title\":\"T\",\"content\":\"c\",\"entities\":" + entities + "}")).andExpect(status().isBadRequest());
    }
  }

  @Test
  void sourceEntitiesCountHowManyReadableSourcesShareThem() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String first = indexed(admin, note(admin, "One", null, "[" + ANA + "]"));
    indexed(admin, note(admin, "Two", null, "[" + ANA + "]"));
    indexed(admin, note(admin, "Hidden", "kb-eng", "[" + ANA + "]"));

    mvc.perform(get("/api/entities/source/" + first).session(admin)).andExpect(jsonPath("$[0].name").value("Ana Silva"))
        .andExpect(jsonPath("$[0].kind").value("person")).andExpect(jsonPath("$[0].sourceCount").value(3));
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/entities/source/" + first).session(alice)).andExpect(jsonPath("$[0].sourceCount").value(2));
    mvc.perform(get("/api/entities/source/not-an-id").session(alice)).andExpect(status().isNotFound());
  }

  @Test
  void entitySearchReturnsMatchedEntitiesWithTheirPermittedSources() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String open = indexed(admin, note(admin, "Platform handbook", null, "[" + ANA + "]"));
    String restricted = indexed(admin, note(admin, "Engineering roster", "kb-eng", "[" + ANA + "]"));
    MockHttpSession alice = login("alice@test.local");
    String query = "{\"question\":\"Who is Ana Silva?\",\"mode\":\"search\",\"entitySearch\":true}";

    JsonNode result = mapper.readTree(mvc.perform(post("/api/query").session(alice).with(csrf()).contentType(JSON).content(query))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    assertThat(result.path("matchedEntities")).hasSize(1);
    assertThat(result.path("matchedEntities").get(0).path("entity").path("name").asText()).isEqualTo("Ana Silva");
    assertThat(result.path("matchedEntities").get(0).path("sourceIds")).extracting(JsonNode::asText).containsExactly(open).doesNotContain(restricted);
    assertThat(result.path("sources")).extracting(n -> n.path("id").asText()).contains(open).doesNotContain(restricted);
    assertThat(result.path("sources").get(0).path("snippet").asText()).contains("Ana Silva");

    JsonNode adminResult = mapper.readTree(mvc.perform(post("/api/query").session(admin).with(csrf()).contentType(JSON).content(query))
        .andReturn().getResponse().getContentAsString());
    assertThat(adminResult.path("matchedEntities").get(0).path("sourceIds")).hasSize(2);
  }

  @Test
  void entitySearchCanBeTurnedOffAndNeverMatchesLockedDocumentsForUsers() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = indexed(admin, note(admin, "Handbook", null, "[" + ANA + "]"));
    MockHttpSession alice = login("alice@test.local");

    mvc.perform(post("/api/query").session(alice).with(csrf()).contentType(JSON)
        .content("{\"question\":\"Who is Ana Silva?\",\"mode\":\"search\",\"entitySearch\":false}")).andExpect(jsonPath("$.matchedEntities").doesNotExist());
    mvc.perform(put("/api/knowledge/" + id + "/lock").session(admin).with(csrf()).contentType(JSON).content("{\"locked\":true}")).andExpect(status().isNoContent());
    mvc.perform(post("/api/query").session(alice).with(csrf()).contentType(JSON)
        .content("{\"question\":\"Who is Ana Silva?\",\"mode\":\"search\"}")).andExpect(jsonPath("$.matchedEntities").doesNotExist());
  }

  @Test
  void shortOrUnrelatedQuestionsMatchNothing() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    indexed(admin, note(admin, "Handbook", null, "[" + ANA + "]"));
    mvc.perform(post("/api/query").session(admin).with(csrf()).contentType(JSON)
        .content("{\"question\":\"What is the refund policy?\",\"mode\":\"search\"}")).andExpect(jsonPath("$.matchedEntities").doesNotExist());
  }

  // ---- moving a document between groups ---------------------------------------------------------------------

  @Test
  void movingADocumentRemovesItFromTheOldSourceAndIndexesItInTheNewOne() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    String id = indexed(admin, note(admin, "Movable", null, null));
    mvc.perform(get("/api/knowledge/" + id).session(alice)).andExpect(status().isOk());

    mvc.perform(put("/api/knowledge/" + id).session(admin).with(csrf()).contentType(JSON)
            .content("{\"title\":\"Movable\",\"content\":\"Body of Movable\",\"group\":\"kb-eng\"}"))
        .andExpect(status().isOk());
    await().atMost(Duration.ofSeconds(10)).until(() -> "completed".equals(statusOf(admin, id)));

    var order = inOrder(index);
    order.verify(index).deletePage(eq("kb-all"), eq(id), any(UUID.class));
    order.verify(index).putPage(eq("kb-eng"), eq(id), any(String.class), any(UUID.class));
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(jsonPath("$.accessGroup").value("kb-eng"));
    mvc.perform(get("/api/knowledge/" + id).session(alice)).andExpect(status().isNotFound());
    assertThat(jdbc.sql("SELECT action FROM audit_log WHERE action = 'knowledge.move'").query(String.class).list()).hasSize(1);
  }

  @Test
  void movingToAnUnknownGroupIsRejectedAndChangesNothing() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = indexed(admin, note(admin, "Stay", null, null));
    mvc.perform(put("/api/knowledge/" + id).session(admin).with(csrf()).contentType(JSON)
        .content("{\"title\":\"Stay\",\"content\":\"c\",\"group\":\"tg-nope\"}")).andExpect(status().isBadRequest());
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(jsonPath("$.accessGroup").value("kb-all"));
  }

  @Test
  void editingWithoutAGroupLeavesTheDocumentWhereItIs() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = indexed(admin, note(admin, "Here", "kb-eng", null));
    mvc.perform(put("/api/knowledge/" + id).session(admin).with(csrf()).contentType(JSON)
        .content("{\"title\":\"Here too\",\"content\":\"c\"}")).andExpect(status().isOk());
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(jsonPath("$.accessGroup").value("kb-eng")).andExpect(jsonPath("$.title").value("Here too"));
    assertThat(adminId).isPositive();
  }
}
