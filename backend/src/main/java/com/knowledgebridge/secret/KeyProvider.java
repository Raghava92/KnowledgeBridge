package com.knowledgebridge.secret;

import java.util.List;
import java.util.Optional;
import javax.crypto.SecretKey;

/**
 * Where the key-encryption keys come from. {@link SecretCipher} gives every stored secret its own random data key and wraps
 * that data key with the current key-encryption key, recording the key's id beside it, so keys can be rotated and retired.
 *
 * <p>The built-in provider ({@link EnvironmentKeyProvider}) reads {@code KB_SECRET_KEY} and, while rotating, the retired
 * keys in {@code KB_SECRET_KEY_PREVIOUS}. A company that keeps keys in a key service (AWS KMS, Azure Key Vault, HashiCorp
 * Vault, Windows DPAPI) implements this interface as a Spring bean marked {@code @Primary}; nothing else changes.
 * Implementations must never log key material and must return the same key for the same id for as long as any secret
 * wrapped with it is stored.
 */
public interface KeyProvider {
  /** The id new secrets are wrapped under, or null when no key is configured (secrets then cannot be stored). */
  String currentId();

  /** The 256-bit AES key-encryption key with this id; empty when the id is unknown or retired. */
  Optional<SecretKey> key(String id);

  /** Every id this provider can still unwrap, the current one first. */
  List<String> ids();
}
