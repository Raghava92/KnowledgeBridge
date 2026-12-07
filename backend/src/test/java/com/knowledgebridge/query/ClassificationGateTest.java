package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** The rule that keeps restricted and confidential knowledge away from models that must not see it. */
class ClassificationGateTest {
  @Test
  void restrictedKnowledgeReachesOnlyALocalModel() {
    assertThat(ClassificationGate.allows("restricted", true, false)).isTrue();
    assertThat(ClassificationGate.allows("restricted", false, false)).isFalse();
    assertThat(ClassificationGate.allows("restricted", false, true)).as("zero retention is not enough for restricted").isFalse();
  }

  @Test
  void confidentialKnowledgeNeedsALocalOrZeroRetentionModel() {
    assertThat(ClassificationGate.allows("confidential", true, false)).isTrue();
    assertThat(ClassificationGate.allows("confidential", false, true)).isTrue();
    assertThat(ClassificationGate.allows("confidential", false, false)).isFalse();
  }

  @Test
  void publicAndInternalKnowledgeReachAnyModel() {
    for (String level : new String[] {"public", "internal"}) {
      assertThat(ClassificationGate.allows(level, false, false)).as(level).isTrue();
    }
  }

  @Test
  void anUnrecognisedLevelIsTreatedAsRestricted() {
    assertThat(ClassificationGate.allows("top-secret", false, true)).isFalse();
    assertThat(ClassificationGate.allows("top-secret", true, false)).isTrue();
    assertThat(ClassificationGate.LEVELS).containsExactly("public", "internal", "confidential", "restricted");
  }
}
