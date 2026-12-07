package com.knowledgebridge.ops;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.secret.SecretCipher;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * A tamper-evident copy of the audit log for auditors. The export is JSON Lines. Each entry line is
 * {@code {"entry": "<the entry as JSON text>", "prev": "<hex>", "hash": "<hex>"}} with {@code hash = SHA-256(prev + entry)}
 * over the exact entry text, so removing, reordering or editing any line breaks every hash after it, and checking needs no
 * JSON re-formatting. The last line is an Ed25519 signature over {@code "knowledgebridge-audit-v1|from|to|count|lastHash"}.
 * Anyone holding the public key verifies a file offline with {@code tools/audit/verify-audit-export.mjs}.
 *
 * <p>The signing key pair is made on first use; its private half is stored only as SecretCipher ciphertext (so
 * KB_SECRET_KEY, or KB_SECRET_KEY_COMMAND, is required). Extension point: a company with an HSM or a key service replaces
 * {@link #keys()} with a call that signs there; the file format stays the same.
 */
@Service
public class AuditExport {
  /** Most entries in one export; ask for a shorter period beyond this. */
  public static final int MAX_ENTRIES = 100_000;
  private static final String SETTING = "audit_signing_key";
  private static final String GENESIS = "0".repeat(64);

  /** The public half for auditors: algorithm, base64 X.509 key, and a short fingerprint to read over the phone. */
  public record SigningKey(String algorithm, String publicKey, String fingerprint) {}

  private final JdbcClient jdbc;
  private final SecretCipher cipher;
  private final ObjectMapper mapper;

  public AuditExport(JdbcClient jdbc, SecretCipher cipher, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.cipher = cipher;
    this.mapper = mapper;
  }

  /** The public key auditors pin. */
  public SigningKey signingKey() {
    PublicKey key = keys().getPublic();
    return new SigningKey("Ed25519", Base64.getEncoder().encodeToString(key.getEncoded()), fingerprint(key));
  }

  /** Entries with {@code from <= at < to}, oldest first, chained and signed. */
  public String export(Instant from, Instant to) {
    if (from == null || to == null || !from.isBefore(to)) throw new Rejected("audit-range");
    List<Map<String, Object>> rows = jdbc.sql("SELECT id, at, actor_id, action, target, detail FROM audit_log "
            + "WHERE at >= :from AND at < :to ORDER BY at, id LIMIT :max")
        .param("from", OffsetDateTime.ofInstant(from, java.time.ZoneOffset.UTC))
        .param("to", OffsetDateTime.ofInstant(to, java.time.ZoneOffset.UTC)).param("max", MAX_ENTRIES + 1)
        .query((rs, i) -> {
          Map<String, Object> row = new java.util.LinkedHashMap<>();
          row.put("id", rs.getLong("id"));
          row.put("at", rs.getObject("at", OffsetDateTime.class).toInstant().toString());
          long actor = rs.getLong("actor_id");
          row.put("actorId", rs.wasNull() ? null : actor);
          row.put("action", rs.getString("action"));
          row.put("target", rs.getString("target"));
          row.put("detail", rs.getString("detail"));
          return row;
        }).list();
    if (rows.size() > MAX_ENTRIES) throw new Rejected("audit-range-too-large");
    StringBuilder out = new StringBuilder();
    String previous = GENESIS;
    for (Map<String, Object> row : rows) {
      String entry = json(row);
      String hash = sha256(previous + entry);
      out.append(json(mapper.createObjectNode().put("entry", entry).put("prev", previous).put("hash", hash))).append('\n');
      previous = hash;
    }
    KeyPair keys = keys();
    String signed = "knowledgebridge-audit-v1|" + from + "|" + to + "|" + rows.size() + "|" + previous;
    ObjectNode footer = mapper.createObjectNode().put("type", "signature").put("version", 1).put("from", from.toString())
        .put("to", to.toString()).put("count", rows.size()).put("lastHash", previous).put("algorithm", "Ed25519")
        .put("publicKey", Base64.getEncoder().encodeToString(keys.getPublic().getEncoded()))
        .put("signature", sign(keys.getPrivate(), signed));
    return out.append(json(footer)).append('\n').toString();
  }

  private synchronized KeyPair keys() {
    if (!cipher.available()) throw new Rejected("secret-key-missing");
    String stored = jdbc.sql("SELECT value FROM app_settings WHERE key = :k").param("k", SETTING).query(String.class)
        .optional().orElse(null);
    try {
      KeyFactory factory = KeyFactory.getInstance("Ed25519");
      if (stored != null) {
        Map<?, ?> parts = mapper.readValue(stored, Map.class);
        PublicKey pub = factory.generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode((String) parts.get("public"))));
        byte[] wrapped = Base64.getDecoder().decode((String) parts.get("private"));
        byte[] pkcs8 = Base64.getDecoder().decode(cipher.decrypt(wrapped, SETTING));
        return new KeyPair(pub, factory.generatePrivate(new PKCS8EncodedKeySpec(pkcs8)));
      }
      KeyPair made = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
      String value = mapper.writeValueAsString(Map.of(
          "public", Base64.getEncoder().encodeToString(made.getPublic().getEncoded()),
          "private", Base64.getEncoder().encodeToString(
              cipher.encrypt(Base64.getEncoder().encodeToString(made.getPrivate().getEncoded()), SETTING))));
      int inserted = jdbc.sql("INSERT INTO app_settings(key, value) VALUES (:k, :v) ON CONFLICT (key) DO NOTHING")
          .param("k", SETTING).param("v", value).update();
      // Another server made the key first: use the stored one, so every export is signed with the same key.
      return inserted == 1 ? made : keys();
    } catch (GeneralSecurityException | JacksonException e) {
      throw new IllegalStateException("Audit signing key unusable", e);
    }
  }

  private static String sign(PrivateKey key, String text) {
    try {
      Signature signer = Signature.getInstance("Ed25519");
      signer.initSign(key);
      signer.update(text.getBytes(StandardCharsets.UTF_8));
      return Base64.getEncoder().encodeToString(signer.sign());
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("Ed25519 unavailable", e);
    }
  }

  static String sha256(String text) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  private static String fingerprint(PublicKey key) {
    return sha256(Base64.getEncoder().encodeToString(key.getEncoded())).substring(0, 16);
  }

  private String json(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }
}
