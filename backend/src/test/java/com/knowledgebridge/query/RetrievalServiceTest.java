package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.query.RetrievalService.Hit;
import com.knowledgebridge.web.UnavailableException;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class RetrievalServiceTest {
  private final AccessService access = mock(AccessService.class);
  private final GbrainIndex index = mock(GbrainIndex.class);
  private final KnowledgeRepository repository = mock(KnowledgeRepository.class);
  private final RetrievalService service = new RetrievalService(access, index, repository);
  private final KbPrincipal user = new KbPrincipal(7, "u@x", "U", "USER", "h");

  private final UUID a = UUID.randomUUID();
  private final UUID b = UUID.randomUUID();
  private final UUID c = UUID.randomUUID();

  @BeforeEach
  void permit() {
    when(access.permittedSources(user)).thenReturn(new LinkedHashSet<>(List.of("kb-all", "kb-eng")));
    when(access.canRead(any(), any())).thenAnswer(i -> Set.of("kb-all", "kb-eng").contains(i.getArgument(1)));
  }

  private Row row(UUID id, String group, String status) {
    return new Row(id, group, "T-" + id.toString().substring(0, 4), null, "md", null, false, "", status, null, 1,
        "Owner", Instant.now(), null, null, false, null, "[]");
  }

  private void stored(UUID id, String group, String status) {
    when(repository.find(id)).thenReturn(Optional.of(row(id, group, status)));
  }

  private Passage p(String group, UUID id, long chunk, double score) {
    return new Passage(group, GbrainIndex.slug(id.toString()), chunk, "text " + chunk, score);
  }

  @Test
  void fusesSourcesByReciprocalRankAndKeepsOneHitPerDocument() {
    when(index.query(eq("kb-all"), any(), anyInt())).thenReturn(List.of(p("kb-all", a, 1, 0.9), p("kb-all", a, 2, 0.8), p("kb-all", b, 3, 0.5)));
    when(index.query(eq("kb-eng"), any(), anyInt())).thenReturn(List.of(p("kb-eng", c, 4, 0.7)));
    stored(a, "kb-all", "completed");
    stored(b, "kb-all", "completed");
    stored(c, "kb-eng", "completed");

    List<Hit> hits = service.search(user, "q");

    assertThat(hits).extracting(h -> h.document().id()).containsExactly(a, c, b);
    assertThat(hits).extracting(Hit::rank).containsExactly(1, 2, 3);
    assertThat(hits.get(0).passages()).hasSize(2);
  }

  @Test
  void neverQueriesASourceTheUserMayNotRead() {
    when(access.permittedSources(user)).thenReturn(new LinkedHashSet<>(List.of("kb-all")));
    when(index.query(eq("kb-all"), any(), anyInt())).thenReturn(List.of());

    service.search(user, "q");

    verify(index, never()).query(eq("kb-eng"), any(), anyInt());
  }

  @Test
  void dropsDocumentsDeletedOrNotCompletedSinceIndexing() {
    when(index.query(eq("kb-all"), any(), anyInt())).thenReturn(List.of(p("kb-all", a, 1, 0.9), p("kb-all", b, 2, 0.8), p("kb-all", c, 3, 0.7)));
    when(index.query(eq("kb-eng"), any(), anyInt())).thenReturn(List.of());
    when(repository.find(a)).thenReturn(Optional.empty());
    stored(b, "kb-all", "processing");
    stored(c, "kb-all", "completed");

    assertThat(service.search(user, "q")).extracting(h -> h.document().id()).containsExactly(c);
  }

  @Test
  void dropsAPassageWhoseDocumentLivesInAnotherGroup() {
    when(index.query(eq("kb-all"), any(), anyInt())).thenReturn(List.of(p("kb-all", a, 1, 0.9)));
    when(index.query(eq("kb-eng"), any(), anyInt())).thenReturn(List.of());
    stored(a, "kb-eng", "completed");

    assertThat(service.search(user, "q")).isEmpty();
  }

  @Test
  void dropsDocumentsTheUserCannotReadEvenIfGbrainReturnedThem() {
    when(access.permittedSources(user)).thenReturn(new LinkedHashSet<>(List.of("kb-all")));
    org.mockito.Mockito.doReturn(false).when(access).canRead(any(), eq("kb-eng"));
    when(index.query(eq("kb-all"), any(), anyInt())).thenReturn(List.of(p("kb-eng", a, 1, 0.9)));
    stored(a, "kb-eng", "completed");

    assertThat(service.search(user, "q")).isEmpty();
  }

  @Test
  void gbrainOutageIsUnavailableNotAnEmptyResult() {
    when(index.query(any(), any(), anyInt())).thenThrow(new GbrainException("unreachable", true));

    assertThatThrownBy(() -> service.search(user, "q")).isInstanceOf(UnavailableException.class);
  }

  @Test
  void aConnectionDroppedOnceIsRetriedAndTheSearchStillAnswers() {
    UUID a = UUID.randomUUID();
    when(index.query(eq("kb-all"), any(), anyInt())).thenThrow(new GbrainException("unreachable", true))
        .thenReturn(List.of(p("kb-all", a, 1, 0.9)));
    stored(a, "kb-all", "completed");

    assertThat(service.search(user, "q")).hasSize(1);
    org.mockito.Mockito.verify(index, org.mockito.Mockito.times(2)).query(eq("kb-all"), any(), anyInt());
  }
}
