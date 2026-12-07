package com.knowledgebridge.knowledge;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Random;
import org.junit.jupiter.api.Test;

/** SimHash: small edits stay close, unrelated texts stay far, and the order of the checks does not matter. */
class SimHashTest {
  private static final String[] VOCABULARY = ("refund policy employees leave annual senior junior invoice payment vendor contract laptop "
      + "onboarding access network database failover alarm incident runbook support carrier shipping international orders approval "
      + "manager request timeout service configured quarterly report budget forecast review process document template").split(" ");

  private static String text(long seed, int words) {
    Random random = new Random(seed);
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < words; i++) out.append(VOCABULARY[random.nextInt(VOCABULARY.length)]).append(random.nextInt(50)).append(' ');
    return out.toString().strip();
  }

  private static long fingerprint(String text) {
    Long value = ContentHashes.simhash(text);
    assertThat(value).isNotNull();
    return value;
  }

  @Test
  void theSameWordsGiveTheSameFingerprintWhateverTheSpacingOrCase() {
    String base = text(1, 150);
    assertThat(fingerprint(base.toUpperCase().replace(" ", "\n\n  "))).isEqualTo(fingerprint(base));
  }

  @Test
  void aFewChangedWordsStayWithinTheNearThreshold() {
    String base = text(2, 200);
    String[] words = base.split(" ");
    words[40] = "changed";
    words[120] = "edited";
    assertThat(ContentHashes.distance(fingerprint(base), fingerprint(String.join(" ", words)))).isLessThanOrEqualTo(DuplicateService.NEAR_MAX_DISTANCE);
  }

  @Test
  void unrelatedTextsAreFarApart() {
    int close = 0;
    for (int seed = 10; seed < 40; seed++) {
      if (ContentHashes.distance(fingerprint(text(seed, 200)), fingerprint(text(seed + 1000, 200))) <= DuplicateService.NEAR_MAX_DISTANCE) close++;
    }
    assertThat(close).as("unrelated pairs that look near").isZero();
  }

  @Test
  void textWithNoWordsHasNoFingerprint() {
    assertThat(ContentHashes.simhash("")).isNull();
    assertThat(ContentHashes.simhash(" -- ** ")).isNull();
    assertThat(ContentHashes.simhash(null)).isNull();
  }

  @Test
  void aVeryShortTextStillGetsAFingerprint() {
    assertThat(ContentHashes.simhash("hello")).isNotNull();
  }
}
