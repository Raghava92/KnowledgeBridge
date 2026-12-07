package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.ingest.ChapterSummaries;
import java.time.Duration;
import java.util.List;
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

/**
 * Slow GBrain and slow models must not make people wait: Trash answers at once (the index pages go in the background),
 * and a long item is searchable before its chapter summaries are written.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class IndexingSpeedIT {
  private static final String SECRET = UUID.randomUUID().toString();
  private static final long SLOW_MS = 2500;

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;
  @MockitoBean ChapterSummaries summaries;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('speed@test.local', 'Admin', :p, 'ADMIN')")
        .param("p", encoder.encode(SECRET)).update();
  }

  private MockHttpSession login() throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"speed@test.local\",\"password\":\"" + SECRET + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private String upload(MockHttpSession admin, String text) throws Exception {
    String body = mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "long.md", "text/markdown",
        text.getBytes())).session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    return mapper.readTree(body).get("id").asText();
  }

  private String state(MockHttpSession admin, String id) throws Exception {
    return mapper.readTree(mvc.perform(get("/api/knowledge/" + id).session(admin)).andReturn().getResponse().getContentAsString())
        .path("status").asText();
  }

  private static String longDocument() {
    StringBuilder text = new StringBuilder("# Handbook\n\n");
    for (int n = 1; n <= 12; n++) text.append("## Chapter ").append(n).append("\n\n").append(("Rule " + n + " applies to every team. ").repeat(60)).append("\n\n");
    return text.toString();
  }

  @Test
  void trashAnswersWithoutWaitingForTheIndex() throws Exception {
    var admin = login();
    String id = upload(admin, "Hotels are capped at 180 euros per night.");
    await().atMost(Duration.ofSeconds(10)).until(() -> "completed".equals(state(admin, id)));
    doAnswer(call -> { Thread.sleep(SLOW_MS); return null; }).when(index).deletePage(anyString(), anyString(), any());
    doAnswer(call -> { Thread.sleep(SLOW_MS); return null; }).when(index).deletePage(anyString(), anyString(), anyInt(), any());
    long started = System.nanoTime();
    mvc.perform(post("/api/trash/" + id).session(admin).with(csrf())).andExpect(status().is2xxSuccessful());
    long took = (System.nanoTime() - started) / 1_000_000;
    assertThat(took).as("Trash request time in ms").isLessThan(SLOW_MS / 2);
    // Hidden at once, and the index pages still go.
    mvc.perform(get("/api/knowledge/" + id).session(admin)).andExpect(status().isNotFound());
    await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> verify(index, atLeastOnce()).deletePage(anyString(), eq(id), anyInt(), any()));
  }

  @Test
  void aLongItemIsSearchableBeforeItsSummariesAreWritten() throws Exception {
    when(summaries.summarize(any(), anyString(), any())).thenAnswer(call -> {
      Thread.sleep(SLOW_MS * 2);
      return List.of(new com.knowledgebridge.ingest.Sections.Section("Summary", "", "A handbook of twelve team rules."));
    });
    var admin = login();
    String id = upload(admin, longDocument());
    await().atMost(Duration.ofMillis(SLOW_MS)).until(() -> "completed".equals(state(admin, id)));
    // The summary page follows later, after the section pages, as the next page number.
    await().atMost(Duration.ofSeconds(15)).untilAsserted(() -> {
      int sections = jdbc.sql("SELECT count(*) FROM document_sections WHERE document_id = :d AND path = 'Summary'")
          .param("d", UUID.fromString(id)).query(Integer.class).single();
      assertThat(sections).isEqualTo(1);
    });
    int count = jdbc.sql("SELECT index_sections FROM documents WHERE id = :d").param("d", UUID.fromString(id)).query(Integer.class).single();
    verify(index, atLeastOnce()).putPage(anyString(), eq(GbrainIndex.sectionId(id, count - 1)), anyString(), any());
  }
}
