package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class RetrievalLockTest {
  @Test
  void lockedDocumentsNeverReachSearchOrSynthesis() {
    AccessService access = mock(AccessService.class);
    GbrainIndex index = mock(GbrainIndex.class);
    KnowledgeRepository repository = mock(KnowledgeRepository.class);
    KbPrincipal admin = new KbPrincipal(1, "a@x", "A", "ADMIN", "h");
    UUID id = UUID.randomUUID();
    when(access.permittedSources(admin)).thenReturn(new LinkedHashSet<>(List.of("kb-all")));
    when(access.canRead(any(), any())).thenReturn(true);
    when(index.query(eq("kb-all"), any(), anyInt()))
        .thenReturn(List.of(new Passage("kb-all", GbrainIndex.slug(id.toString()), 1, "text", 0.9)));
    when(repository.find(id)).thenReturn(Optional.of(new Row(id, "kb-all", "T", null, "md", null, false, "x",
        "completed", null, 1, "Owner", Instant.now(), null, null, true, null, "[]")));

    // Even an ADMIN who may read the document in the roster must not get it as evidence while it is locked.
    assertThat(new RetrievalService(access, index, repository).search(admin, "q")).isEmpty();
  }
}
