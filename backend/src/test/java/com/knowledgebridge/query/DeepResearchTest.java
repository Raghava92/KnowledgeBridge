package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.models.ModelService;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Extended thinking's research loop: coverage per part, follow-up searches, conflicts, outline and safe failure. */
class DeepResearchTest {
  private final ObjectMapper mapper = new ObjectMapper();
  private final KbPrincipal user = new KbPrincipal(1, "u@x", "U", "USER", "h");
  private final ModelService.Selected model = new ModelService.Selected(UUID.randomUUID(), "m",
      new LlmClient.Target("m", "cloud", "openai-compatible", "https://x", "m", "k", 1000, 30));

  private static RetrievalService.Hit hit(int rank, String title, String... texts) {
    Row row = new Row(UUID.randomUUID(), "kb-all", title, null, "md", null, false, "", "completed", null, 1, "Owner",
        Instant.now(), null, null, false, null, "[]");
    List<Passage> passages = new ArrayList<>();
    for (String text : texts) passages.add(new Passage("kb-all", "kb-" + title, passages.size(), text, 0.5));
    return new RetrievalService.Hit(rank, row, passages);
  }

  private static LlmClient.Completion reply(String json) {
    return new LlmClient.Completion(json, 10, 5, null, 0, 15);
  }

  @Test
  void searchesAgainForAMissingPartAndKeepsTheNewPassage() {
    LlmRouter router = mock(LlmRouter.class);
    when(router.complete(any(), eq(DeepResearch.SYSTEM), anyString(), any())).thenReturn(
        reply("""
            {"parts":[{"part":"refund window","passages":["E1"],"answered":true},
                      {"part":"who approves","passages":[],"answered":false}],
             "followUps":["refund approver"],"conflicts":[],"outline":["E1 gives the window."]}"""),
        reply("""
            {"parts":[{"part":"refund window","passages":["E1"],"answered":true},
                      {"part":"who approves","passages":["E2"],"answered":true}],
             "followUps":[],"conflicts":["E1 says 30 days, E2 says 14 days"],
             "outline":["E1 gives the window.","E2 names the approver."]}"""));
    RetrievalService retrieval = mock(RetrievalService.class);
    when(retrieval.searchWide(any(), eq("refund approver"))).thenReturn(List.of(hit(1, "Approvals", "Finance approves refunds.")));
    List<String> steps = new ArrayList<>();

    var done = new DeepResearch(router, mapper, retrieval).research(model, user, "Refund window and who approves?",
        List.of("refund window", "who approves"), List.of(hit(1, "Refunds", "Refunds within 30 days.")), hits -> hits, steps::add);

    assertThat(done.hits()).hasSize(2);
    assertThat(done.hits().get(1).passages()).extracting(Passage::text).containsExactly("Finance approves refunds.");
    assertThat(done.calls()).hasSize(2);
    assertThat(done.analysis().missing()).isEmpty();
    assertThat(done.analysis().conflicts()).containsExactly("E1 says 30 days, E2 says 14 days");
    assertThat(steps).anyMatch(step -> step.startsWith("Not answered yet: who approves. Searching again for: refund approver"))
        .anyMatch(step -> step.startsWith("The extra searches added 1 passage(s)"))
        .anyMatch(step -> step.equals("Reasoning step 2: E2 names the approver."))
        .anyMatch(step -> step.startsWith("The sources disagree"));
  }

  @Test
  void stopsWhenAFollowUpFindsNothingNew() {
    LlmRouter router = mock(LlmRouter.class);
    when(router.complete(any(), eq(DeepResearch.SYSTEM), anyString(), any())).thenReturn(reply("""
        {"parts":[{"part":"owner","passages":[],"answered":false}],"followUps":["policy owner"],"conflicts":[],"outline":[]}"""));
    RetrievalService retrieval = mock(RetrievalService.class);
    var start = List.of(hit(1, "Refunds", "Refunds within 30 days."));
    when(retrieval.searchWide(any(), any())).thenReturn(start);
    List<String> steps = new ArrayList<>();

    var done = new DeepResearch(router, mapper, retrieval).research(model, user, "Who owns it?", List.of(), start, h -> h, steps::add);

    assertThat(done.hits()).isEqualTo(start);
    assertThat(done.calls()).hasSize(1);
    assertThat(steps).contains("The extra searches found nothing new.").anyMatch(step -> step.startsWith("Still not in the sources: owner"));
  }

  @Test
  void aFailedReadingKeepsTheEvidenceAndSearchesNothing() {
    LlmRouter router = mock(LlmRouter.class);
    when(router.complete(any(), anyString(), anyString(), any())).thenReturn(reply("not json"));
    RetrievalService retrieval = mock(RetrievalService.class);
    var start = List.of(hit(1, "Refunds", "Refunds within 30 days."));

    var done = new DeepResearch(router, mapper, retrieval).research(model, user, "q", List.of(), start, h -> h, s -> { });

    assertThat(done.hits()).isSameAs(start);
    assertThat(done.analysis()).isNull();
    assertThat(DeepResearch.notes(done.analysis())).isEmpty();
    verify(retrieval, never()).searchWide(any(), any());
  }

  @Test
  void readingDropsUnknownIdsAndBoundsEveryList() throws Exception {
    var analysis = DeepResearch.read(mapper.readTree("""
        {"parts":[{"part":"a","passages":["E1","e2","E9","X1","E1"],"answered":true},{"part":"  ","passages":[],"answered":true}],
         "followUps":["1","2","3","4","5"],"conflicts":[],"outline":["one","one","two"]}"""), 2);
    assertThat(analysis.parts()).hasSize(1);
    assertThat(analysis.parts().get(0).passages()).containsExactly("E1", "E2");
    assertThat(analysis.followUps()).hasSize(DeepResearch.MAX_FOLLOW_UPS);
    assertThat(analysis.outline()).containsExactly("one", "two");
  }

  @Test
  void notesFollowTheEvidenceAsAPlanNotAsASource() {
    var analysis = new DeepResearch.Analysis(List.of(new DeepResearch.Coverage("approver", List.of(), false)), List.of(),
        List.of("E1 and E3 differ on the window"), List.of("E1 gives the window."));
    String notes = DeepResearch.notes(analysis);
    assertThat(notes).startsWith("\n<research_notes>").contains("it is not evidence").contains("1. E1 gives the window.")
        .contains("present both sides").contains("Not answered by the evidence").contains("approver").endsWith("</research_notes>\n");
  }

  @Test
  void mergeAddsOnlyUnseenPassagesUpToTheLimit() {
    var current = List.of(hit(1, "A", "same"));
    String[] many = new String[DeepResearch.MAX_NEW_PASSAGES + 3];
    for (int i = 0; i < many.length; i++) many[i] = "new " + i;
    var merged = DeepResearch.merge(current, List.of(hit(1, "A", "same"), hit(2, "B", many)));
    assertThat(merged).hasSize(2);
    assertThat(merged.get(1).passages()).hasSize(DeepResearch.MAX_NEW_PASSAGES);
    assertThat(merged.get(1).rank()).isEqualTo(2);
  }
}
