package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.verify;

import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.ingest.IngestionService;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** A long item becomes many stored, labelled section pages; a shorter revision removes the extra pages; the cache version moves. */
@SpringBootTest
@ActiveProfiles("test")
class LargeItemIT {
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired IngestionService ingestion;
  @MockitoBean GbrainIndex index;
  private long owner;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('big@test.local', 'B', :p, 'ADMIN')")
        .param("p", encoder.encode(UUID.randomUUID().toString())).update();
    owner = jdbc.sql("SELECT id FROM users WHERE username = 'big@test.local'").query(Long.class).single();
  }

  private long sections(UUID id) {
    return jdbc.sql("SELECT count(*) FROM document_sections WHERE document_id = :d").param("d", id).query(Long.class).single();
  }

  private String status(UUID id) {
    return jdbc.sql("SELECT status FROM documents WHERE id = :d").param("d", id).query(String.class).single();
  }

  @Test
  void aLongItemIsStoredAsLabelledSectionsAndShrinksCleanly() {
    StringBuilder book = new StringBuilder();
    for (int chapter = 1; chapter <= 300; chapter++) {
      book.append("## Chapter ").append(chapter).append("\n\n").append(("Fact " + chapter + " is recorded here. ").repeat(60)).append("\n\n");
    }
    long before = jdbc.sql("SELECT version FROM knowledge_version").query(Long.class).single();
    UUID id = ingestion.submitNote("kb-all", "Operations manual", null, false, book.toString(), owner, null);
    await().atMost(Duration.ofSeconds(30)).until(() -> status(id).equals("completed"));
    assertThat(sections(id)).isEqualTo(300);
    assertThat(jdbc.sql("SELECT index_sections FROM documents WHERE id = :d").param("d", id).query(Integer.class).single()).isEqualTo(300);
    assertThat(jdbc.sql("SELECT page FROM document_sections WHERE document_id = :d AND ord = 299").param("d", id).query(String.class).single())
        .startsWith("# Operations manual › Chapter 300").contains("Fact 300 is recorded here.");
    verify(index).putPage(eq("kb-all"), eq(GbrainIndex.sectionId(id.toString(), 299)), anyString(), any(UUID.class));
    assertThat(jdbc.sql("SELECT version FROM knowledge_version").query(Long.class).single()).isGreaterThan(before);

    ingestion.revise(id, "Operations manual", null, false, "## Chapter 1\n\nOnly one chapter left.", null, null);
    await().atMost(Duration.ofSeconds(30)).until(() -> sections(id) == 1 && status(id).equals("completed"));
    // the 299 pages of the old revision are removed exactly
    verify(index, atLeast(1)).deleteSections(eq("kb-all"), eq(id.toString()), eq(1), eq(300), any(UUID.class));
  }
}
