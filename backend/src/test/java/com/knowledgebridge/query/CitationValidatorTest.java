package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.query.CitationValidator.Claimed;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class CitationValidatorTest {
  private final Map<String, String> evidence = Map.of(
      "E1", "# Leave policy\n\nEmployees accrue   25 days\nof leave per year.",
      "E2", "Refunds are processed within five business days.");

  private List<CitationValidator.Accepted> check(String id, String quote) {
    return CitationValidator.validate(List.of(new Claimed(id, quote)), evidence);
  }

  @Test
  void whitespaceDifferencesAreNormalizedAway() {
    assertThat(check("E1", "accrue 25 days of leave per year")).hasSize(1);
  }

  @Test
  void fabricatedQuoteIsRejected() {
    assertThat(check("E2", "Refunds are processed within two business days.")).isNull();
  }

  @Test
  void caseChangesAreNotVerbatim() {
    assertThat(check("E2", "refunds are processed within five business days")).isNull();
  }

  @Test
  void quoteMustComeFromTheCitedEvidenceNotAnotherBlock() {
    assertThat(check("E1", "Refunds are processed within five business days")).isNull();
  }

  @Test
  void unknownEvidenceIdIsRejected() {
    assertThat(check("E9", "Refunds are processed")).isNull();
  }

  @Test
  void tooShortQuotesAndEmptyListsAreRejected() {
    assertThat(check("E2", "Refunds")).isNull();
    assertThat(CitationValidator.validate(List.of(), evidence)).isNull();
    assertThat(CitationValidator.validate(null, evidence)).isNull();
  }

  @Test
  void oneBadCitationRejectsTheWholeAnswer() {
    var claimed = List.of(new Claimed("E2", "Refunds are processed within five"), new Claimed("E2", "made up sentence here"));
    assertThat(CitationValidator.validate(claimed, evidence)).isNull();
  }
}
