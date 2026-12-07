package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.query.RetrievalService;
import com.knowledgebridge.query.SparseIndex;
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

/** The sparse keyword index finds exact codes in stored sections, only in readable groups, even when GBrain finds nothing. */
@SpringBootTest
@ActiveProfiles("test")
class SparseIndexIT {
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @Autowired IngestionService ingestion;
  @Autowired SparseIndex sparse;
  @Autowired RetrievalService retrieval;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('sp@test.local', 'S', :p, 'USER')")
        .param("p", encoder.encode(UUID.randomUUID().toString())).update();
    when(index.query(anyString(), anyString(), anyInt())).thenReturn(List.of());
  }

  @Test
  void exactCodesAreFoundByKeywordsAlone() {
    long owner = users.findByEmail("sp@test.local").orElseThrow().id();
    UUID id = ingestion.submitNote("kb-all", "Warehouse SOP", null, false,
        "## Receiving\n\nAt site WH-17B damaged pallets go to bay Q1 within 30 minutes.\n\n## Safety\n\nWear a vest.", owner, null);
    await().atMost(Duration.ofSeconds(20)).until(() -> "completed".equals(
        jdbc.sql("SELECT status FROM documents WHERE id = :d").param("d", id).query(String.class).single()));
    assertThat(sparse.search("Where do damaged pallets go at WH-17B?", List.of("kb-all")).get("kb-all"))
        .first().satisfies(p -> assertThat(p.text()).contains("bay Q1"));
    assertThat(sparse.search("damaged pallets", List.of("kb-eng"))).isEmpty();
    assertThat(SparseIndex.class).isNotNull();
    var principal = users.findByEmail("sp@test.local").orElseThrow();
    assertThat(retrieval.search(principal, "Where do damaged pallets go at WH-17B?")).extracting(h -> h.document().id()).containsExactly(id);
  }
}
