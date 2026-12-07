package com.knowledgebridge.auth;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.ImageIO;

/** RFC 6238 time-based one-time passwords: HMAC-SHA1, 30 second steps, 6 digits, as every authenticator app expects. */
public final class Totp {
  static final int STEP_SECONDS = 30;
  static final int DIGITS = 6;
  private static final String BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  private static final SecureRandom RANDOM = new SecureRandom();

  private Totp() {}

  public static byte[] newSecret() {
    byte[] secret = new byte[20];
    RANDOM.nextBytes(secret);
    return secret;
  }

  public static String base32(byte[] data) {
    StringBuilder out = new StringBuilder();
    int buffer = 0;
    int bits = 0;
    for (byte b : data) {
      buffer = (buffer << 8) | (b & 0xff);
      bits += 8;
      while (bits >= 5) {
        out.append(BASE32.charAt((buffer >> (bits - 5)) & 31));
        bits -= 5;
      }
    }
    if (bits > 0) out.append(BASE32.charAt((buffer << (5 - bits)) & 31));
    return out.toString();
  }

  public static long stepAt(long epochSeconds) {
    return epochSeconds / STEP_SECONDS;
  }

  public static String code(byte[] secret, long step) {
    try {
      Mac mac = Mac.getInstance("HmacSHA1");
      mac.init(new SecretKeySpec(secret, "HmacSHA1"));
      byte[] counter = new byte[8];
      for (int i = 7; i >= 0; i--) {
        counter[i] = (byte) (step >>> (8 * (7 - i)));
      }
      byte[] hash = mac.doFinal(counter);
      int offset = hash[hash.length - 1] & 0x0f;
      int binary = ((hash[offset] & 0x7f) << 24) | ((hash[offset + 1] & 0xff) << 16)
          | ((hash[offset + 2] & 0xff) << 8) | (hash[offset + 3] & 0xff);
      return String.format("%0" + DIGITS + "d", binary % 1_000_000);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("HmacSHA1 unavailable");
    }
  }

  /**
   * Returns the time step the code belongs to, or -1. Only the code of the CURRENT 30-second step is valid: a code that
   * has expired is refused. {@code graceSeconds} (default 0) can accept the step that just ended, but only during that
   * many seconds right after the boundary, to cover network delay. Callers must refuse a step that is not newer than
   * the last accepted one, so a code cannot be used twice.
   */
  public static long match(byte[] secret, String submitted, long epochSeconds, int graceSeconds) {
    if (submitted == null || !submitted.matches("\\d{" + DIGITS + "}")) return -1;
    long step = stepAt(epochSeconds);
    if (same(code(secret, step), submitted)) return step;
    if (graceSeconds > 0 && epochSeconds % STEP_SECONDS < graceSeconds && same(code(secret, step - 1), submitted)) return step - 1;
    return -1;
  }

  /**
   * Enrolment only: the code from the step before, the current one or the next is accepted, so a phone whose clock is a few
   * seconds off can still be paired. Nothing is protected by this code yet (it only proves the app holds the secret), and
   * every later sign-in uses the strict {@link #match}.
   */
  public static long matchEnrollment(byte[] secret, String submitted, long epochSeconds) {
    if (submitted == null || !submitted.matches("\\d{" + DIGITS + "}")) return -1;
    long step = stepAt(epochSeconds);
    for (long candidate : new long[] {step, step - 1, step + 1}) {
      if (same(code(secret, candidate), submitted)) return candidate;
    }
    return -1;
  }

  private static boolean same(String expected, String given) {
    return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), given.getBytes(StandardCharsets.UTF_8));
  }

  public static String uri(byte[] secret, String account) {
    String issuer = "KnowledgeBridge";
    return "otpauth://totp/" + enc(issuer) + ":" + enc(account) + "?secret=" + base32(secret) + "&issuer=" + enc(issuer)
        + "&algorithm=SHA1&digits=" + DIGITS + "&period=" + STEP_SECONDS;
  }

  /** The otpauth URI as a PNG data URI, drawn with the JDK's ImageIO from a ZXing module matrix. */
  public static String qrDataUri(String content) {
    try {
      BitMatrix matrix = new QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 0, 0,
          Map.of(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M, EncodeHintType.MARGIN, 2));
      int scale = 6;
      BufferedImage image = new BufferedImage(matrix.getWidth() * scale, matrix.getHeight() * scale, BufferedImage.TYPE_INT_RGB);
      for (int y = 0; y < image.getHeight(); y++) {
        for (int x = 0; x < image.getWidth(); x++) {
          image.setRGB(x, y, matrix.get(x / scale, y / scale) ? 0x000000 : 0xFFFFFF);
        }
      }
      ByteArrayOutputStream png = new ByteArrayOutputStream();
      ImageIO.write(image, "png", png);
      return "data:image/png;base64," + Base64.getEncoder().encodeToString(png.toByteArray());
    } catch (WriterException | IOException e) {
      throw new IllegalStateException("QR code could not be drawn");
    }
  }

  private static String enc(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }
}
