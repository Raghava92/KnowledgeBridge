package com.knowledgebridge.knowledge;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ContentHashesTest {
  @Test
  void spacingCaseAndLineBreaksDoNotMatter() {
    assertThat(ContentHashes.hash("Refund  policy\n\nSee the Terms.")).isEqualTo(ContentHashes.hash("  refund policy see the terms. "));
  }

  @Test
  void differentTextHasADifferentHash() {
    assertThat(ContentHashes.hash("Refund policy")).isNotEqualTo(ContentHashes.hash("Refund policies"));
  }

  @Test
  void textWithNothingToCompareHasNoHash() {
    assertThat(ContentHashes.hash("")).isNull();
    assertThat(ContentHashes.hash(" \n -- \t ")).isNull();
    assertThat(ContentHashes.hash(null)).isNull();
  }

  @Test
  void theHashIs64HexCharacters() {
    assertThat(ContentHashes.hash("hello")).matches("[0-9a-f]{64}");
  }
}
