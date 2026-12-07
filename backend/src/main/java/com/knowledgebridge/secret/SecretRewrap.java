package com.knowledgebridge.secret;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.util.Base64;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Key rotation. Started with {@code KB_REWRAP_SECRETS=true} after {@code KB_SECRET_KEY} is set to a new key and the old one
 * is moved to {@code KB_SECRET_KEY_PREVIOUS}: every stored secret's data key is re-wrapped under the new key in one
 * transaction, without decrypting the secret itself. The log reports how many were moved and how many older-format values
 * remain (those are upgraded when they are next saved); once that number is zero the old key can be removed.
 */
@Component
public class SecretRewrap implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(SecretRewrap.class);

  /** Every table column that holds a {@link SecretCipher} value. A new encrypted column is added here. */
  static final List<Map.Entry<String, String>> COLUMNS = List.of(
      Map.entry("models", "api_key_enc"), Map.entry("group_tokens", "token_enc"),
      Map.entry("integration_connections", "token"), Map.entry("integration_connections", "refresh_token"),
      Map.entry("rest_connectors", "auth_secret"), Map.entry("mcp_servers", "auth_secret"), Map.entry("mcp_account_tokens", "secret"),
      Map.entry("user_security", "totp_secret"), Map.entry("bridge_settings", "teams_workflow_url"));
  /** Single sign-on client secrets live base64-encoded inside this JSON setting. */
  static final String SSO_SETTING = "sso_providers";
  /** JSON settings whose entries each keep a base64-encoded {@code secret}: single sign-on and the plugins' sign-in apps. */
  static final List<String> JSON_SETTINGS = List.of(SSO_SETTING, "plugin_oauth_apps");

  private final JdbcClient jdbc;
  private final SecretCipher cipher;
  private final ObjectMapper mapper;
  private final TransactionTemplate transactions;
  private final boolean enabled;

  public SecretRewrap(JdbcClient jdbc, SecretCipher cipher, ObjectMapper mapper, TransactionTemplate transactions,
      @Value("${KB_REWRAP_SECRETS:false}") boolean enabled) {
    this.jdbc = jdbc;
    this.cipher = cipher;
    this.mapper = mapper;
    this.transactions = transactions;
    this.enabled = enabled;
  }

  @Override
  public void run(ApplicationArguments args) {
    if (!enabled) return;
    if (!cipher.available()) throw new IllegalStateException("KB_REWRAP_SECRETS needs KB_SECRET_KEY");
    Result result = transactions.execute(status -> rewrapAll());
    log.info("Secret rotation: {} re-wrapped under key {}, {} older-format values remain", result.moved(),
        cipher.currentKeyId(), result.olderFormat());
  }

  /** What a rotation changed. */
  public record Result(int moved, int olderFormat) {}

  /** Re-wraps every stored secret that is not under the current key; one transaction when called from {@link #run}. */
  public Result rewrapAll() {
    int moved = 0;
    int older = 0;
    for (Map.Entry<String, String> column : COLUMNS) {
      String sql = "SELECT " + column.getValue() + " FROM " + column.getKey() + " WHERE " + column.getValue() + " IS NOT NULL";
      for (byte[] stored : jdbc.sql(sql).query((rs, i) -> rs.getBytes(1)).list()) {
        if ("v1".equals(SecretCipher.keyIdOf(stored).orElse(""))) older++;
        Optional<byte[]> renewed = cipher.rewrap(stored);
        if (renewed.isEmpty()) continue;
        jdbc.sql("UPDATE " + column.getKey() + " SET " + column.getValue() + " = :n WHERE " + column.getValue() + " = :o")
            .param("n", renewed.get()).param("o", stored).update();
        moved++;
      }
    }
    for (String key : JSON_SETTINGS) {
      int[] json = rewrapJson(key);
      moved += json[0];
      older += json[1];
    }
    return new Result(moved, older);
  }

  private int[] rewrapJson(String key) {
    String json = jdbc.sql("SELECT value FROM app_settings WHERE key = :k").param("k", key).query(String.class)
        .optional().orElse(null);
    if (json == null) return new int[] {0, 0};
    int moved = 0;
    int older = 0;
    try {
      ObjectNode all = (ObjectNode) mapper.readTree(json);
      for (String name : all.propertyNames()) {
        var provider = all.get(name);
        if (!(provider instanceof ObjectNode node) || node.path("secret").asText("").isEmpty()) continue;
        byte[] stored = Base64.getDecoder().decode(node.path("secret").asText());
        if ("v1".equals(SecretCipher.keyIdOf(stored).orElse(""))) older++;
        Optional<byte[]> renewed = cipher.rewrap(stored);
        if (renewed.isEmpty()) continue;
        node.put("secret", Base64.getEncoder().encodeToString(renewed.get()));
        moved++;
      }
      if (moved > 0) {
        jdbc.sql("UPDATE app_settings SET value = :v WHERE key = :k").param("v", all.toString()).param("k", key).update();
      }
    } catch (tools.jackson.core.JacksonException | ClassCastException | IllegalArgumentException e) {
      log.warn("Secrets in the {} setting were not re-wrapped: the setting could not be read", key);
    }
    return new int[] {moved, older};
  }
}
