package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class QueryFiltersTest {
  private static final LocalDate TODAY = LocalDate.of(2026, 11, 17);

  private static RetrievalService.Hit hit(String type, String created, String description) {
    Row row = new Row(UUID.randomUUID(), "kb-all", "t", description, type, null, false, "", "completed", null, 1, "a",
        Instant.parse(created), 1L, null, false, null, "[]");
    return new RetrievalService.Hit(1, row, List.of(new Passage("kb-all", "kb-x", 1, "x", 0.5)));
  }

  @Test
  void readsTypesDatesAndLatestFromTheQuestion() {
    QueryFilters f = QueryFilters.parse("What did the Q3 planning meeting recording say after September?", TODAY);
    assertThat(QueryFilters.parse("What should the on-call engineer check first?", TODAY).empty()).isTrue();
    assertThat(f.types()).contains("vtt", "audio", "video");
    assertThat(f.after()).isEqualTo(Instant.parse("2026-10-01T00:00:00Z"));
    QueryFilters y = QueryFilters.parse("Which PDFs from 2025 mention refunds?", TODAY);
    assertThat(y.types()).containsExactly("pdf");
    assertThat(y.after()).isEqualTo(Instant.parse("2025-01-01T00:00:00Z"));
    assertThat(y.before()).isEqualTo(Instant.parse("2026-01-01T00:00:00Z"));
    assertThat(QueryFilters.parse("What is the latest pricing?", TODAY).latest()).isTrue();
    assertThat(QueryFilters.parse("How many days of annual leave do I get?", TODAY).empty()).isTrue();
    assertThat(QueryFilters.parse("Any emails about the invoice?", TODAY).mail()).isTrue();
  }

  @Test
  void filtersSharpenButNeverEmptyTheResults() {
    var pdf = hit("pdf", "2025-03-01T00:00:00Z", null);
    var note = hit("note", "2026-03-01T00:00:00Z", null);
    var mail = hit("note", "2026-03-02T00:00:00Z", "Gmail · Bo <bo@example.com>");
    assertThat(QueryFilters.parse("pdfs from 2025", TODAY).apply(List.of(note, pdf))).extracting(h -> h.document().type())
        .containsExactly("pdf", "note"); // matching first, nothing dropped
    assertThat(QueryFilters.parse("spreadsheet totals", TODAY).apply(List.of(note, pdf))).hasSize(2); // nothing matches: unfiltered
    assertThat(QueryFilters.parse("emails about the offsite", TODAY).apply(List.of(note, mail)))
        .extracting(h -> h.document().description()).first().isEqualTo("Gmail · Bo <bo@example.com>");
    assertThat(QueryFilters.parse("latest notes", TODAY).apply(List.of(pdf, note))).extracting(h -> h.document().type())
        .containsExactly("note", "pdf");
  }
}
