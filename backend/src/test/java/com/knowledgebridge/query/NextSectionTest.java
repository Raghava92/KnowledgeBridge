package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class NextSectionTest {
  private static final String FIRST = "# Refund policy (page 1)\n\n" + "Refunds are possible within 30 days. ".repeat(20)
      + "The refund is paid to the original card";
  private static final String SECOND = "# Refund policy (page 2)\n\nwithin 5 business days after the return arrives.";

  private static Row row(UUID id) {
    return new Row(id, "kb-all", "Refund policy", null, "pdf", "refund.pdf", false, "", "completed", null, 1, "a",
        Instant.now(), 1L, "application/pdf", false, null, "[]");
  }

  private static RetrievalService.SectionPages store(Map<Integer, String> pages) {
    return (id, ord) -> pages.get(ord);
  }

  @Test
  void aMatchAtTheEndOfASectionBringsTheNextSection() {
    UUID id = UUID.randomUUID();
    Passage match = new Passage("kb-all", GbrainIndex.slug(id.toString()), 1, FIRST, 0.8);
    List<RetrievalService.Hit> out = RetrievalService.withNextSections(List.of(new RetrievalService.Hit(1, row(id), List.of(match))), 3,
        store(Map.of(0, FIRST, 1, SECOND)));
    assertThat(out.get(0).passages()).hasSize(2);
    assertThat(out.get(0).passages().get(1).text()).contains("(page 2)").contains("within 5 business days");
    assertThat(out.get(0).passages().get(1).documentId()).isEqualTo(id.toString());
  }

  @Test
  void aMatchInTheMiddleAFullHitOrTheLastSectionIsLeftAlone() {
    UUID id = UUID.randomUUID();
    Passage middle = new Passage("kb-all", GbrainIndex.slug(id.toString()), 1, "Refunds are possible within 30 days.", 0.8);
    var pages = store(Map.of(0, FIRST, 1, SECOND));
    assertThat(RetrievalService.withNextSections(List.of(new RetrievalService.Hit(1, row(id), List.of(middle))), 3, pages)
        .get(0).passages()).hasSize(1);
    Passage end = new Passage("kb-all", GbrainIndex.slug(id.toString()), 1, FIRST, 0.8);
    assertThat(RetrievalService.withNextSections(List.of(new RetrievalService.Hit(1, row(id), List.of(end))), 1, pages)
        .get(0).passages()).hasSize(1);
    assertThat(RetrievalService.withNextSections(List.of(new RetrievalService.Hit(1, row(id), List.of(end))), 3, store(Map.of(0, FIRST)))
        .get(0).passages()).hasSize(1);
  }
}
