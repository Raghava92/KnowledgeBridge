package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.ingest.ChapterSummaries;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.ingest.Sections;
import com.knowledgebridge.query.EntityLinks;
import com.knowledgebridge.query.RetrievalService;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** Tagged people are linked to the sections that name them, and a question naming them finds those sections. */
@SpringBootTest
@ActiveProfiles("test")
class EntityLinksIT {
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @Autowired IngestionService ingestion;
  @Autowired EntityLinks links;
  @Autowired RetrievalService retrieval;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('el@test.local', 'E', :p, 'USER')")
        .param("p", encoder.encode(UUID.randomUUID().toString())).update();
    when(index.query(anyString(), anyString(), anyInt())).thenReturn(List.of());
  }

  @Test
  void aQuestionNamingAPersonReachesTheSectionsThatMentionThem() {
    long owner = users.findByEmail("el@test.local").orElseThrow().id();
    String entities = "[{\"name\":\"Tom Lee\",\"kind\":\"person\",\"aliases\":[\"Tom\"]}]";
    String md = "## Budget\n\nFinance approved the budget.\n\n## Freeze\n\nTom sends the freeze announcement by August 28.";
    UUID id = ingestion.submitNote("kb-all", "Q3 planning", null, false, md, owner, entities);
    await().atMost(Duration.ofSeconds(20)).until(() -> "completed".equals(
        jdbc.sql("SELECT status FROM documents WHERE id = :d").param("d", id).query(String.class).single()));
    assertThat(jdbc.sql("SELECT ord FROM entity_mentions WHERE document_id = :d AND name_key = 'tom'").param("d", id)
        .query(Integer.class).list()).containsExactly(1);

    var passages = links.passages("What does Tom own in Q3?", List.of("kb-all"));
    assertThat(passages.get("kb-all")).singleElement().satisfies(p -> assertThat(p.text()).contains("freeze announcement"));
    assertThat(links.passages("What does Tom own?", List.of("kb-eng"))).isEmpty();
    assertThat(links.passages("What does Tomato cost?", List.of("kb-all"))).isEmpty();

    var principal = users.findByEmail("el@test.local").orElseThrow();
    assertThat(retrieval.search(principal, "What does Tom own in Q3?")).extracting(h -> h.document().id()).containsExactly(id);
  }

  @Test
  void chaptersGroupSectionsByTheirTopHeading() {
    var sections = List.of(new Sections.Section("Travel", "", "a"), new Sections.Section("Travel › Hotels", "", "b"),
        new Sections.Section("Leave", "", "c"), new Sections.Section("", "", "d"));
    assertThat(ChapterSummaries.chapters(sections).keySet()).containsExactly("Travel", "Leave", "Item");
  }
}
