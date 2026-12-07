package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.query.ClassificationGate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

/** Classification in PostgreSQL and the gate that keeps sensitive documents away from models that must not see them. */
@SpringBootTest
@ActiveProfiles("test")
class ClassificationIT {
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ClassificationGate gate;

  long adminId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('admin@test.local','Admin',:p,'ADMIN') RETURNING id")
        .param("p", encoder.encode(UUID.randomUUID().toString())).query(Long.class).single();
  }

  private String document(String classification) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id, classification) VALUES (:i, 'kb-all', 't', 'note', 'x', 'completed', :o, :c)")
        .param("i", id).param("o", adminId).param("c", classification).update();
    return id.toString();
  }

  private ModelService.Selected model(String hosting, UUID id) {
    LlmClient.Target target = mock(LlmClient.Target.class);
    when(target.hosting()).thenReturn(hosting);
    ModelService.Selected selected = mock(ModelService.Selected.class);
    when(selected.target()).thenReturn(target);
    when(selected.id()).thenReturn(id);
    return selected;
  }

  @Test
  void aNewDocumentIsInternalByDefaultAndTheDatabaseRefusesAnUnknownLevel() {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id) VALUES (:i, 'kb-all', 't', 'note', 'x', 'completed', :o)")
        .param("i", id).param("o", adminId).update();
    assertThat(gate.classify(List.of(id.toString())).get(id.toString())).isEqualTo("internal");
    assertThatThrownBy(() -> document("top-secret")).hasMessageContaining("classification");
  }

  @Test
  void anExternalModelNeverSeesRestrictedOrConfidentialDocuments() {
    String open = document("internal");
    String confidential = document("confidential");
    String restricted = document("restricted");
    ModelService.Selected external = model("api", UUID.randomUUID());
    assertThat(gate.permitted(external, List.of(open, confidential, restricted), id -> id)).containsExactly(open);
  }

  @Test
  void aLocalModelMaySeeEverything() {
    String confidential = document("confidential");
    String restricted = document("restricted");
    ModelService.Selected local = model("local", UUID.randomUUID());
    assertThat(gate.permitted(local, List.of(confidential, restricted), id -> id)).containsExactly(confidential, restricted);
  }

  @Test
  void aZeroRetentionModelMaySeeConfidentialButStillNotRestricted() {
    UUID modelId = UUID.randomUUID();
    jdbc.sql("INSERT INTO models(id, name, provider, purpose, hosting, protocol, endpoint, provider_model, zero_retention) VALUES (:i, 'zr', 'p', 'generation', 'api', 'openai', 'https://8.8.8.8', 'm', TRUE)")
        .param("i", modelId).update();
    String confidential = document("confidential");
    String restricted = document("restricted");
    assertThat(gate.zeroRetention(modelId.toString())).isTrue();
    assertThat(gate.permitted(model("api", modelId), List.of(confidential, restricted), id -> id)).containsExactly(confidential);
  }

  @Test
  void aDocumentTheDatabaseDoesNotKnowIsTreatedAsRestricted() {
    String ghost = UUID.randomUUID().toString();
    assertThat(gate.permitted(model("api", UUID.randomUUID()), List.of(ghost), id -> id)).isEmpty();
  }
}
