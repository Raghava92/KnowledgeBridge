package com.knowledgebridge.secret;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class SecretCipherTest {
  private static String key(int fill) {
    byte[] raw = new byte[32];
    Arrays.fill(raw, (byte) fill);
    return Base64.getEncoder().encodeToString(raw);
  }

  private final SecretCipher cipher = new SecretCipher(key(7));

  @Test
  void roundTripsAndNeverStoresPlaintext() {
    byte[] stored = cipher.encrypt("sk-live-secret-value", "model-1");
    assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain("secret-value");
    assertThat(cipher.decrypt(stored, "model-1")).isEqualTo("sk-live-secret-value");
  }

  @Test
  void everyEncryptionUsesAFreshNonce() {
    assertThat(cipher.encrypt("same", "m")).isNotEqualTo(cipher.encrypt("same", "m"));
  }

  @Test
  void aCiphertextCannotBeMovedToAnotherRow() {
    byte[] stored = cipher.encrypt("k", "model-1");
    assertThatThrownBy(() -> cipher.decrypt(stored, "model-2")).isInstanceOf(SecretCipher.SecretException.class);
  }

  @Test
  void anyModifiedByteFailsClosed() {
    byte[] stored = cipher.encrypt("k-value", "m");
    for (int i = 0; i < stored.length; i++) {
      byte[] tampered = stored.clone();
      tampered[i] ^= 0x01;
      int index = i;
      assertThatThrownBy(() -> cipher.decrypt(tampered, "m")).as("byte %d", index).isInstanceOf(SecretCipher.SecretException.class);
    }
  }

  @Test
  void aDifferentMasterKeyCannotDecrypt() {
    byte[] stored = cipher.encrypt("k", "m");
    assertThatThrownBy(() -> new SecretCipher(key(9)).decrypt(stored, "m")).isInstanceOf(SecretCipher.SecretException.class);
  }

  @Test
  void withoutAMasterKeyNothingCanBeStored() {
    SecretCipher none = new SecretCipher("");
    assertThat(none.available()).isFalse();
    assertThatThrownBy(() -> none.encrypt("k", "m")).isInstanceOf(SecretCipher.SecretException.class);
  }

  @Test
  void eachSecretHasItsOwnDataKeyWrappedUnderANamedKey() {
    byte[] stored = cipher.encrypt("k", "m");
    assertThat(stored[0]).isEqualTo((byte) 2);
    assertThat(SecretCipher.keyIdOf(stored)).contains(cipher.currentKeyId());
  }

  @Test
  void rotationReWrapsTheDataKeyAndTheOldKeyCanThenBeRemoved() {
    byte[] stored = cipher.encrypt("sk-rotate-me", "model-1");
    SecretCipher rotating = new SecretCipher(new EnvironmentKeyProvider(key(9), key(7)));
    assertThat(rotating.decrypt(stored, "model-1")).isEqualTo("sk-rotate-me");
    byte[] renewed = rotating.rewrap(stored).orElseThrow();
    assertThat(SecretCipher.keyIdOf(renewed)).contains(rotating.currentKeyId());
    assertThat(rotating.rewrap(renewed)).isEmpty();
    SecretCipher newKeyOnly = new SecretCipher(key(9));
    assertThat(newKeyOnly.decrypt(renewed, "model-1")).isEqualTo("sk-rotate-me");
    assertThatThrownBy(() -> newKeyOnly.decrypt(stored, "model-1")).isInstanceOf(SecretCipher.SecretException.class);
  }

  @Test
  void valuesInTheOlderFormatStillDecryptWithAnyConfiguredKey() throws Exception {
    byte[] older = versionOne("sk-old", "model-1", key(7));
    assertThat(SecretCipher.keyIdOf(older)).contains("v1");
    assertThat(cipher.decrypt(older, "model-1")).isEqualTo("sk-old");
    assertThat(new SecretCipher(new EnvironmentKeyProvider(key(9), key(7))).decrypt(older, "model-1")).isEqualTo("sk-old");
    assertThat(cipher.rewrap(older)).isEmpty();
  }

  /** The version 1 layout: version byte, nonce, then the value sealed directly with the key-encryption key. */
  private static byte[] versionOne(String value, String owner, String base64Key) throws Exception {
    byte[] nonce = new byte[12];
    new java.security.SecureRandom().nextBytes(nonce);
    javax.crypto.Cipher gcm = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
    gcm.init(javax.crypto.Cipher.ENCRYPT_MODE, new javax.crypto.spec.SecretKeySpec(Base64.getDecoder().decode(base64Key), "AES"),
        new javax.crypto.spec.GCMParameterSpec(128, nonce));
    gcm.updateAAD(("kb-model:" + owner).getBytes(StandardCharsets.UTF_8));
    byte[] sealed = gcm.doFinal(value.getBytes(StandardCharsets.UTF_8));
    byte[] out = new byte[1 + 12 + sealed.length];
    out[0] = 1;
    System.arraycopy(nonce, 0, out, 1, 12);
    System.arraycopy(sealed, 0, out, 13, sealed.length);
    return out;
  }

  @Test
  void malformedMasterKeysAreRejectedAtStartup() {
    assertThatThrownBy(() -> new SecretCipher("not base64!!")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> new SecretCipher(Base64.getEncoder().encodeToString(new byte[16]))).isInstanceOf(IllegalStateException.class);
  }
}
