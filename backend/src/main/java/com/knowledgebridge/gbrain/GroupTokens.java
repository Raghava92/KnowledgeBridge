package com.knowledgebridge.gbrain;

import com.knowledgebridge.secret.SecretCipher;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Finds the GBrain token for a group: the one configured in local.properties (the original groups) or, for groups
 * created from the app, the encrypted copy in group_tokens. Plaintext tokens live only in this cache and in memory.
 */
@Component
public class GroupTokens {
  private final GbrainProperties properties;
  private final JdbcClient jdbc;
  private final SecretCipher cipher;
  private final Map<String, String> cache = new ConcurrentHashMap<>();

  public GroupTokens(GbrainProperties properties, JdbcClient jdbc, SecretCipher cipher) {
    this.properties = properties;
    this.jdbc = jdbc;
    this.cipher = cipher;
  }

  private static String owner(String group) {
    return "group:" + group;
  }

  public Optional<String> tokenFor(String group) {
    String configured = properties.tokens() == null ? null : properties.tokens().get(group);
    if (configured != null && !configured.isBlank()) return Optional.of(configured);
    String cached = cache.get(group);
    if (cached != null) return Optional.of(cached);
    if (!cipher.available()) return Optional.empty();
    Optional<byte[]> stored = jdbc.sql("SELECT token_enc FROM group_tokens WHERE group_id = :g").param("g", group)
        .query((rs, i) -> rs.getBytes(1)).optional();
    if (stored.isEmpty()) return Optional.empty();
    try {
      String token = cipher.decrypt(stored.get(), owner(group));
      cache.put(group, token);
      return Optional.of(token);
    } catch (SecretCipher.SecretException e) {
      return Optional.empty(); // fail closed: an unreadable token means the group is unavailable
    }
  }

  public boolean has(String group) {
    return tokenFor(group).isPresent();
  }

  public void store(String group, String token) {
    byte[] encrypted = cipher.encrypt(token, owner(group));
    jdbc.sql("INSERT INTO group_tokens(group_id, token_enc) VALUES (:g, :t) ON CONFLICT (group_id) DO UPDATE SET token_enc = EXCLUDED.token_enc")
        .param("g", group).param("t", encrypted).update();
    cache.put(group, token);
  }

  public void forget(String group) {
    cache.remove(group);
    jdbc.sql("DELETE FROM group_tokens WHERE group_id = :g").param("g", group).update();
  }
}
