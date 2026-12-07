package com.knowledgebridge.secret;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Optional;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Encrypts every stored credential (model API keys, plugin and MCP tokens, SSO client secrets, authenticator seeds, group
 * search tokens) with AES-256-GCM, using envelope encryption:
 * <ol>
 *   <li>each secret gets its own random 256-bit data key, which encrypts the value with the owning row bound as associated
 *       data, so a ciphertext copied to another row, a changed byte or a wrong key all fail closed;</li>
 *   <li>the data key is itself encrypted (wrapped) with a key-encryption key from the {@link KeyProvider}, and the
 *       key's id is stored beside it, so keys can be rotated: {@link #rewrap} re-wraps the small data key under the new key
 *       without touching the value.</li>
 * </ol>
 * Layout (version 2): {@code 2 | id length | key id | wrap nonce (12) | wrapped data key (48) | nonce (12) | ciphertext and tag}.
 * Version 1 values (the value encrypted directly with the key-encryption key) are still read, with any configured key.
 */
public class SecretCipher {
  private static final byte V1 = 1;
  private static final byte V2 = 2;
  private static final int NONCE_BYTES = 12;
  private static final int TAG_BITS = 128;
  private static final int WRAPPED_BYTES = 32 + 16;
  private static final SecureRandom RANDOM = new SecureRandom();

  private final KeyProvider keys;

  public SecretCipher(KeyProvider keys) {
    this.keys = keys;
  }

  /** A cipher over {@code KB_SECRET_KEY} alone (tests and tools); the application uses the configured {@link KeyProvider}. */
  public SecretCipher(String base64Key) {
    this(new EnvironmentKeyProvider(base64Key, null));
  }

  public boolean available() {
    return keys.currentId() != null && keys.key(keys.currentId()).isPresent();
  }

  /** The id new secrets are wrapped under (for reports); null when no key is configured. */
  public String currentKeyId() {
    return keys.currentId();
  }

  public byte[] encrypt(String plaintext, String ownerId) {
    String id = keys.currentId();
    SecretKey kek = id == null ? null : keys.key(id).orElse(null);
    if (kek == null) throw new SecretException();
    byte[] dataKey = new byte[32];
    RANDOM.nextBytes(dataKey);
    try {
      byte[] wrapNonce = nonce();
      byte[] wrapped = gcm(Cipher.ENCRYPT_MODE, kek, wrapNonce, wrapAad(id), dataKey, 0, dataKey.length);
      byte[] valueNonce = nonce();
      byte[] value = plaintext.getBytes(StandardCharsets.UTF_8);
      byte[] sealed = gcm(Cipher.ENCRYPT_MODE, new SecretKeySpec(dataKey, "AES"), valueNonce, aad(ownerId), value, 0, value.length);
      byte[] idBytes = id.getBytes(StandardCharsets.US_ASCII);
      return ByteBuffer.allocate(2 + idBytes.length + NONCE_BYTES + wrapped.length + NONCE_BYTES + sealed.length)
          .put(V2).put((byte) idBytes.length).put(idBytes).put(wrapNonce).put(wrapped).put(valueNonce).put(sealed).array();
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("Encryption failed");
    } finally {
      Arrays.fill(dataKey, (byte) 0);
    }
  }

  /** Throws {@link SecretException} for a wrong or retired key, wrong owner or any modification; never returns partial data. */
  public String decrypt(byte[] stored, String ownerId) {
    if (stored == null || stored.length < 1) throw new SecretException();
    if (stored[0] == V1) return decryptV1(stored, ownerId);
    if (stored[0] != V2) throw new SecretException();
    Envelope envelope = Envelope.parse(stored);
    byte[] dataKey = unwrap(envelope);
    try {
      byte[] value = gcm(Cipher.DECRYPT_MODE, new SecretKeySpec(dataKey, "AES"), envelope.valueNonce, aad(ownerId), stored,
          envelope.sealedOffset, stored.length - envelope.sealedOffset);
      return new String(value, StandardCharsets.UTF_8);
    } catch (GeneralSecurityException e) {
      throw new SecretException();
    } finally {
      Arrays.fill(dataKey, (byte) 0);
    }
  }

  /**
   * The same secret with its data key wrapped under the current key, or empty when it already is (or is a version 1 value,
   * which needs its owner to be re-encrypted and is upgraded the next time it is saved). The value itself is not decrypted.
   */
  public Optional<byte[]> rewrap(byte[] stored) {
    if (stored == null || stored.length < 1 || stored[0] != V2) return Optional.empty();
    Envelope envelope = Envelope.parse(stored);
    String current = keys.currentId();
    if (current == null || current.equals(envelope.keyId)) return Optional.empty();
    SecretKey kek = keys.key(current).orElseThrow(SecretException::new);
    byte[] dataKey = unwrap(envelope);
    try {
      byte[] wrapNonce = nonce();
      byte[] wrapped = gcm(Cipher.ENCRYPT_MODE, kek, wrapNonce, wrapAad(current), dataKey, 0, dataKey.length);
      byte[] idBytes = current.getBytes(StandardCharsets.US_ASCII);
      int sealedLength = stored.length - envelope.valueNonceOffset;
      return Optional.of(ByteBuffer.allocate(2 + idBytes.length + NONCE_BYTES + wrapped.length + sealedLength)
          .put(V2).put((byte) idBytes.length).put(idBytes).put(wrapNonce).put(wrapped)
          .put(stored, envelope.valueNonceOffset, sealedLength).array());
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("Encryption failed");
    } finally {
      Arrays.fill(dataKey, (byte) 0);
    }
  }

  /** The key id a stored secret is wrapped under; "v1" for the older layout, empty when it is not a secret. */
  public static Optional<String> keyIdOf(byte[] stored) {
    if (stored == null || stored.length < 1) return Optional.empty();
    if (stored[0] == V1) return Optional.of("v1");
    if (stored[0] != V2) return Optional.empty();
    return Optional.of(Envelope.parse(stored).keyId);
  }

  private byte[] unwrap(Envelope envelope) {
    SecretKey kek = keys.key(envelope.keyId).orElseThrow(SecretException::new);
    try {
      return gcm(Cipher.DECRYPT_MODE, kek, envelope.wrapNonce, wrapAad(envelope.keyId), envelope.wrapped, 0, envelope.wrapped.length);
    } catch (GeneralSecurityException e) {
      throw new SecretException();
    }
  }

  /** Version 1: the value encrypted directly with a key-encryption key; every configured key is tried. */
  private String decryptV1(byte[] stored, String ownerId) {
    if (stored.length < 1 + NONCE_BYTES + 16) throw new SecretException();
    byte[] nonce = Arrays.copyOfRange(stored, 1, 1 + NONCE_BYTES);
    for (String id : keys.ids()) {
      SecretKey kek = keys.key(id).orElse(null);
      if (kek == null) continue;
      try {
        return new String(gcm(Cipher.DECRYPT_MODE, kek, nonce, aad(ownerId), stored, 1 + NONCE_BYTES,
            stored.length - 1 - NONCE_BYTES), StandardCharsets.UTF_8);
      } catch (GeneralSecurityException e) {
        // not this key; try the next one
      }
    }
    throw new SecretException();
  }

  private static byte[] gcm(int mode, SecretKey key, byte[] nonce, byte[] aad, byte[] input, int offset, int length)
      throws GeneralSecurityException {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(mode, key, new GCMParameterSpec(TAG_BITS, nonce));
    cipher.updateAAD(aad);
    return cipher.doFinal(input, offset, length);
  }

  private static byte[] nonce() {
    byte[] nonce = new byte[NONCE_BYTES];
    RANDOM.nextBytes(nonce);
    return nonce;
  }

  private static byte[] aad(String ownerId) {
    return ("kb-model:" + ownerId).getBytes(StandardCharsets.UTF_8);
  }

  private static byte[] wrapAad(String keyId) {
    return ("kb-data-key:" + keyId).getBytes(StandardCharsets.UTF_8);
  }

  /** The parts of a version 2 value, read with bounds checks so a damaged value fails closed. */
  private record Envelope(String keyId, byte[] wrapNonce, byte[] wrapped, int valueNonceOffset, byte[] valueNonce, int sealedOffset) {
    static Envelope parse(byte[] stored) {
      if (stored.length < 2) throw new SecretException();
      int idLength = stored[1] & 0xff;
      int wrapNonceOffset = 2 + idLength;
      int wrappedOffset = wrapNonceOffset + NONCE_BYTES;
      int valueNonceOffset = wrappedOffset + WRAPPED_BYTES;
      int sealedOffset = valueNonceOffset + NONCE_BYTES;
      if (idLength == 0 || stored.length < sealedOffset + 16) throw new SecretException();
      return new Envelope(new String(stored, 2, idLength, StandardCharsets.US_ASCII),
          Arrays.copyOfRange(stored, wrapNonceOffset, wrappedOffset), Arrays.copyOfRange(stored, wrappedOffset, valueNonceOffset),
          valueNonceOffset, Arrays.copyOfRange(stored, valueNonceOffset, sealedOffset), sealedOffset);
    }
  }

  /** Deliberately message-free: the cause of a failure is never revealed to callers or logs. */
  public static class SecretException extends RuntimeException {
    public SecretException() {
      super("secret unavailable", null, false, false);
    }
  }
}
