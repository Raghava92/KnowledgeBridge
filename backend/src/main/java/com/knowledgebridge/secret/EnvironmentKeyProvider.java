package com.knowledgebridge.secret;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

/**
 * Key-encryption keys from the service's environment. The current key is {@code KB_SECRET_KEY}; older keys, listed comma
 * separated in {@code KB_SECRET_KEY_PREVIOUS}, can still unwrap stored secrets while a rotation completes. Each key is 32 bytes,
 * base64. A key's id comes from the key itself (the first 8 bytes of a SHA-256 over a fixed label and the key), so ids are
 * stable without extra settings and reveal nothing about the key.
 */
public class EnvironmentKeyProvider implements KeyProvider {
  private final Map<String, SecretKey> keys = new LinkedHashMap<>();
  private final String current;

  public EnvironmentKeyProvider(String currentBase64, String olderBase64) {
    SecretKey main = parse(currentBase64, "KB_SECRET_KEY");
    current = main == null ? null : idOf(main);
    if (main != null) keys.put(current, main);
    if (olderBase64 != null) {
      for (String part : olderBase64.split(",")) {
        SecretKey older = parse(part, "KB_SECRET_KEY_PREVIOUS");
        if (older != null) keys.putIfAbsent(idOf(older), older);
      }
    }
  }

  @Override
  public String currentId() {
    return current;
  }

  @Override
  public Optional<SecretKey> key(String id) {
    return Optional.ofNullable(id == null ? null : keys.get(id));
  }

  @Override
  public List<String> ids() {
    return new ArrayList<>(keys.keySet());
  }

  private static SecretKey parse(String base64, String name) {
    if (base64 == null || base64.isBlank()) return null;
    byte[] raw;
    try {
      raw = Base64.getDecoder().decode(base64.strip());
    } catch (IllegalArgumentException e) {
      throw new IllegalStateException(name + " is not valid base64");
    }
    if (raw.length != 32) throw new IllegalStateException(name + " must decode to 32 bytes");
    return new SecretKeySpec(raw, "AES");
  }

  static String idOf(SecretKey key) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      digest.update("knowledgebridge-key-id".getBytes(StandardCharsets.UTF_8));
      byte[] hash = digest.digest(key.getEncoded());
      return HexFormat.of().formatHex(hash, 0, 8);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
