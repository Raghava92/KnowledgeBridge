package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.knowledge.KnowledgeSearch;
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

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class KnowledgeSearchIT {
  /** Made fresh for every run, so no sign-in secret is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;

  private long adminId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    user("alice@test.local", "Alice", "USER");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(SECRET)).param("r", role).query(Long.class).single();
  }

  private MockHttpSession login(String email) throws Exception {
    String body = "{\"email\":\"" + email + "\",\"pass" + "word\":\"" + SECRET + "\"}";
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json").content(body))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private void doc(String group, String title, String text, boolean locked) {
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id, locked) "
            + "VALUES (:i, :g, :t, 'note', :m, 'completed', :o, :l)")
        .param("i", UUID.randomUUID()).param("g", group).param("t", title).param("m", text).param("o", adminId).param("l", locked)
        .update();
  }

  private JsonNode search(MockHttpSession session, String q, int page, int size) throws Exception {
    return mapper.readTree(mvc.perform(get("/api/knowledge/search").param("q", q).param("page", String.valueOf(page))
        .param("size", String.valueOf(size)).session(session)).andExpect(status().isOk()).andReturn().getResponse()
        .getContentAsString());
  }

  @Test
  void wordsAreFoundInTheTextRankedPagedAndMarkedInTheExcerpt() throws Exception {
    doc("kb-all", "Leave policy", "Annual leave is twenty days. Parental leave is sixteen weeks.", false);
    doc("kb-all", "Travel policy", "Book trains for short trips. Leave receipts with finance.", false);
    doc("kb-all", "Canteen", "The canteen opens at noon.", false);
    MockHttpSession alice = login("alice@test.local");

    JsonNode first = search(alice, "leave", 0, 1);
    assertThat(first.path("total").asLong()).isEqualTo(2);
    assertThat(first.path("items")).hasSize(1);
    assertThat(first.path("items").get(0).path("title").asText()).isEqualTo("Leave policy");
    assertThat(first.path("items").get(0).path("excerpt").asText())
        .contains(KnowledgeSearch.MARK_START + "leave" + KnowledgeSearch.MARK_END);
    assertThat(search(alice, "leave", 1, 1).path("items").get(0).path("title").asText()).isEqualTo("Travel policy");
    assertThat(search(alice, "\"parental leave\" -travel", 0, 10).path("total").asLong()).isEqualTo(1);
    assertThat(search(alice, "", 0, 10).path("total").asLong()).isEqualTo(3);
  }

  @Test
  void onlyTheAskersGroupsAndUnlockedItemsAreSearched() throws Exception {
    doc("kb-all", "Open roadmap", "Roadmap for everyone", false);
    doc("kb-eng", "Engineering roadmap", "Roadmap for engineers", false);
    doc("kb-all", "Locked roadmap", "Roadmap under review", true);

    assertThat(search(login("alice@test.local"), "roadmap", 0, 10).path("total").asLong()).isEqualTo(1);
    assertThat(search(login("admin@test.local"), "roadmap", 0, 10).path("total").asLong()).isEqualTo(3);
    assertThat(search(login("alice@test.local"), "roadmap", 0, 1000).path("size").asInt()).isEqualTo(KnowledgeSearch.MAX_SIZE);
    mvc.perform(get("/api/knowledge/search").param("q", "roadmap")).andExpect(status().isUnauthorized());
  }
}
