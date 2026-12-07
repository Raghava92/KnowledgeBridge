package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.gbrain.Passage;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class LocalRerankerTest {
  @Test
  void hitsAndTheirPassagesAreOrderedByTheBestCrossEncoderScore() {
    Passage a1 = new Passage("kb-all", "kb-a", 1, "lunch menu", 0.9);
    Passage b1 = new Passage("kb-all", "kb-b", 1, "intro", 0.5);
    Passage b2 = new Passage("kb-all", "kb-b", 2, "the migration finishes on Friday", 0.4);
    Passage c1 = new Passage("kb-all", "kb-c", 1, "not scored", 0.3);
    var hits = List.of(new RetrievalService.Hit(1, null, List.of(a1)), new RetrievalService.Hit(2, null, List.of(b1, b2)),
        new RetrievalService.Hit(3, null, List.of(c1)));
    var out = LocalReranker.reorder(hits, Map.of(a1, -9.0, b1, -2.0, b2, 8.5));
    assertThat(out).extracting(h -> h.passages().get(0).text()).containsExactly("the migration finishes on Friday", "lunch menu", "not scored");
    assertThat(out).extracting(RetrievalService.Hit::rank).containsExactly(1, 2, 3);
    assertThat(out.get(0).passages()).extracting(Passage::text).containsExactly("the migration finishes on Friday", "intro");
  }

  @Test
  void everyItemHasItsBestPassageScoredBeforeAnyItemGetsASecondOne() {
    // Eight items with three passages each: in item order only the first four items fitted in the scoring budget.
    List<RetrievalService.Hit> hits = new java.util.ArrayList<>();
    for (int item = 0; item < 8; item++) {
      List<Passage> passages = new java.util.ArrayList<>();
      for (int p = 0; p < 3; p++) passages.add(new Passage("kb-all", "kb-" + item, p, "item " + item + " passage " + p, 0.5));
      hits.add(new RetrievalService.Hit(item + 1, null, passages));
    }

    List<Passage> scored = LocalReranker.candidates(hits);

    assertThat(scored).hasSize(LocalReranker.MAX_PASSAGES);
    assertThat(scored.subList(0, 8)).extracting(Passage::text).allMatch(text -> text.endsWith("passage 0"));
    assertThat(scored).extracting(Passage::slug).contains("kb-7");
    assertThat(scored.subList(8, 12)).extracting(Passage::text).allMatch(text -> text.endsWith("passage 1"));
  }

  @Test
  void aLongPassageIsScoredOnTheWindowThatHoldsTheQuestionsWordsNotOnlyItsOpening() {
    String text = "1. Receiving. Pallets are checked on arrival. ".repeat(18) + "6.2 Orders marked PRIORITY are picked before 11:00 for same-day dispatch. "
        + "7. Returns are booked in the afternoon.";
    assertThat(text.length()).isGreaterThan(LocalReranker.CLIP_CHARS);

    String read = LocalReranker.window(text, "By what time must PRIORITY orders be picked?");

    assertThat(read).hasSizeLessThanOrEqualTo(LocalReranker.CLIP_CHARS).contains("PRIORITY are picked before 11:00");
    assertThat(LocalReranker.window("short text", "anything")).isEqualTo("short text");
  }
}
