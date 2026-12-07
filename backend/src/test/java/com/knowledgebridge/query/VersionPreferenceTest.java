package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class VersionPreferenceTest {
  @Test
  void titlesThatDifferOnlyByVersionOrYearAreOneSeries() {
    assertThat(VersionPreference.sameSeries("pricing-2025.md", "pricing-2026.md")).isTrue();
    assertThat(VersionPreference.sameSeries("product-faq-v1.md", "product-faq-v2.md")).isTrue();
    assertThat(VersionPreference.sameSeries("Security Standard version 3.1", "Security Standard version 3.2")).isTrue();
    assertThat(VersionPreference.sameSeries("Travel policy", "Refund policy")).isFalse();
    assertThat(VersionPreference.sameSeries("2025", "2026")).isFalse(); // nothing left to compare
    assertThat(VersionPreference.sameSeries("handbook.docx", "Handbook.docx")).isFalse(); // the same item name
  }
}
