package com.knowledgebridge.bridge;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Proves a chat request came from Slack or Teams. Slack (read 2026-11-15, docs.slack.dev verifying requests):
 * {@code X-Slack-Signature = "v0=" + hex(HMAC-SHA256(signing secret, "v0:" + timestamp + ":" + raw body))}, timestamp at
 * most five minutes old. Teams outgoing webhook (learn.microsoft.com add-outgoing-webhook, read 2026-11-15):
 * {@code Authorization: HMAC base64(HMAC-SHA256(base64-decoded secret, raw body))}. Comparisons are constant time.
 */
public final class ChatSignatures {
  static final long MAX_SKEW_SECONDS = 300;

  private ChatSignatures() {}

  private static byte[] hmac(byte[] key, byte[] data) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(key, "HmacSHA256"));
      return mac.doFinal(data);
    } catch (NoSuchAlgorithmException | InvalidKeyException e) {
      throw new IllegalStateException(e);
    }
  }

  /** True only for a well-formed, fresh Slack signature over exactly these body bytes. A blank secret refuses everything. */
  public static boolean slack(String secret, String timestamp, String signature, byte[] body, long nowSeconds) {
    if (secret == null || secret.isBlank() || timestamp == null || signature == null || !signature.startsWith("v0=")) return false;
    long sent;
    try {
      sent = Long.parseLong(timestamp.strip());
    } catch (NumberFormatException e) {
      return false;
    }
    if (Math.abs(nowSeconds - sent) > MAX_SKEW_SECONDS) return false;
    byte[] base = ("v0:" + sent + ":").getBytes(StandardCharsets.UTF_8);
    byte[] data = new byte[base.length + body.length];
    System.arraycopy(base, 0, data, 0, base.length);
    System.arraycopy(body, 0, data, base.length, body.length);
    String expected = "v0=" + HexFormat.of().formatHex(hmac(secret.getBytes(StandardCharsets.UTF_8), data));
    return MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII), signature.strip().getBytes(StandardCharsets.US_ASCII));
  }

  /** True only for a Teams outgoing-webhook HMAC over exactly these body bytes. A blank or non-base64 secret refuses all. */
  public static boolean teams(String base64Secret, String authorization, byte[] body) {
    if (base64Secret == null || base64Secret.isBlank() || authorization == null || !authorization.startsWith("HMAC ")) return false;
    byte[] key;
    try {
      key = Base64.getDecoder().decode(base64Secret.strip());
    } catch (IllegalArgumentException e) {
      return false;
    }
    String expected = Base64.getEncoder().encodeToString(hmac(key, body));
    return MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),
        authorization.substring(5).strip().getBytes(StandardCharsets.US_ASCII));
  }
}
