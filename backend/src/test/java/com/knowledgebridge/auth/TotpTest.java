package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class TotpTest {
  /** The SHA-1 secret and expected values of RFC 6238 appendix B (8-digit codes shortened to their last 6 digits). */
  private static final byte[] SECRET = "12345678901234567890".getBytes(StandardCharsets.US_ASCII);

  @Test
  void matchesTheRfc6238Vectors() {
    assertThat(Totp.code(SECRET, Totp.stepAt(59))).isEqualTo("287082");
    assertThat(Totp.code(SECRET, Totp.stepAt(1111111109L))).isEqualTo("081804");
    assertThat(Totp.code(SECRET, Totp.stepAt(1234567890L))).isEqualTo("005924");
  }

  @Test
  void onlyTheCurrentStepIsValidSoExpiredAndFutureCodesAreRefused() {
    long t = 1111111109L;
    long step = Totp.stepAt(t);
    assertThat(Totp.match(SECRET, Totp.code(SECRET, step), t, 0)).isEqualTo(step);
    assertThat(Totp.match(SECRET, Totp.code(SECRET, step - 1), t, 0)).isEqualTo(-1); // already expired
    assertThat(Totp.match(SECRET, Totp.code(SECRET, step + 1), t, 0)).isEqualTo(-1); // not valid yet
    assertThat(Totp.match(SECRET, Totp.code(SECRET, step - 2), t, 0)).isEqualTo(-1);
  }

  @Test
  void aGraceWindowAcceptsTheJustEndedStepOnlyRightAfterTheBoundary() {
    long boundary = (Totp.stepAt(1111111109L) + 1) * 30;
    String ended = Totp.code(SECRET, Totp.stepAt(boundary) - 1);
    assertThat(Totp.match(SECRET, ended, boundary + 1, 3)).isEqualTo(Totp.stepAt(boundary) - 1);
    assertThat(Totp.match(SECRET, ended, boundary + 3, 3)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, ended, boundary + 20, 3)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, ended, boundary + 1, 0)).isEqualTo(-1);
  }

  @Test
  void rejectsMalformedCodes() {
    long now = 100;
    assertThat(Totp.match(SECRET, null, now, 0)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, "12345", now, 0)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, "1234567", now, 0)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, "abcdef", now, 0)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, "12 456", now, 0)).isEqualTo(-1);
  }

  @Test
  void encodesBase32AndBuildsTheProvisioningUri() {
    assertThat(Totp.base32("foobar".getBytes(StandardCharsets.US_ASCII))).isEqualTo("MZXW6YTBOI"); // RFC 4648 vector
    String uri = Totp.uri(SECRET, "ana@example.com");
    assertThat(uri).startsWith("otpauth://totp/KnowledgeBridge:ana%40example.com?secret=" + Totp.base32(SECRET))
        .contains("issuer=KnowledgeBridge").contains("digits=6").contains("period=30");
  }

  @Test
  void drawsAPngQrCode() {
    assertThat(Totp.qrDataUri(Totp.uri(SECRET, "ana@example.com"))).startsWith("data:image/png;base64,iVBOR");
  }

  @Test
  void pairingToleratesOnePeriodOfClockDifferenceButSigningInDoesNot() {
    long t = 1111111109L;
    long step = Totp.stepAt(t);
    for (long offset : new long[] {-1, 0, 1}) {
      assertThat(Totp.matchEnrollment(SECRET, Totp.code(SECRET, step + offset), t)).isEqualTo(step + offset);
    }
    assertThat(Totp.matchEnrollment(SECRET, Totp.code(SECRET, step + 2), t)).isEqualTo(-1);
    assertThat(Totp.matchEnrollment(SECRET, Totp.code(SECRET, step - 2), t)).isEqualTo(-1);
    assertThat(Totp.match(SECRET, Totp.code(SECRET, step + 1), t, 0)).isEqualTo(-1);
  }
}
