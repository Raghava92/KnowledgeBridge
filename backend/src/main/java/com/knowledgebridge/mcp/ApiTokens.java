package com.knowledgebridge.mcp;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.auth.UserRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Personal access tokens for machine clients such as an assistant that uses KnowledgeBridge through MCP. A token acts as its
 * owner with the owner's current groups and role (a disabled or locked owner makes every token useless). Only the SHA-256 of
 * a token is stored; the token itself is shown once, at creation. Tokens expire (at most a year) and can be revoked.
 */
@Service
public class ApiTokens {
  /** One token as listed to its owner; the secret is never part of it. */
  public record View(long id, String name, String prefix, String createdAt, String expiresAt, String lastUsedAt) {}

  /** The one moment the secret exists outside the caller's hands. */
  public record Created(View token, String secret) {}

  static final String PREFIX = "kbp_";
  static final int MAX_PER_USER = 20;
  private static final SecureRandom RANDOM = new SecureRandom();

  private final JdbcClient jdbc;
  private final UserRepository users;
  private final AuditService audit;

  /** Plain wiring. */
  public ApiTokens(JdbcClient jdbc, UserRepository users, AuditService audit) {
    this.jdbc = jdbc;
    this.users = users;
    this.audit = audit;
  }

  static String hash(String token) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Creates a token valid for {@code days} (1 to 365). Rejects a blank or long name and more than 20 live tokens. */
  public Created create(KbPrincipal owner, String name, int days) {
    String clean = name == null ? "" : name.strip();
    if (clean.isEmpty() || clean.length() > 80) throw new IllegalArgumentException("name");
    if (days < 1 || days > 365) throw new IllegalArgumentException("days");
    long live = jdbc.sql("SELECT count(*) FROM api_tokens WHERE user_id = :u AND revoked_at IS NULL AND expires_at > now()")
        .param("u", owner.id()).query(Long.class).single();
    if (live >= MAX_PER_USER) throw new IllegalArgumentException("too-many-tokens");
    byte[] raw = new byte[32];
    RANDOM.nextBytes(raw);
    String secret = PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    String prefix = secret.substring(0, 10);
    long id = jdbc.sql("""
        INSERT INTO api_tokens(user_id, name, token_hash, prefix, expires_at) VALUES (:u, :n, :h, :p, :e) RETURNING id""")
        .param("u", owner.id()).param("n", clean).param("h", hash(secret)).param("p", prefix)
        .param("e", OffsetDateTime.now().plusDays(days)).query(Long.class).single();
    audit.record(owner.id(), "token.create", Long.toString(id), clean);
    return new Created(list(owner.id()).stream().filter(v -> v.id() == id).findFirst().orElseThrow(), secret);
  }

  /** The caller's live tokens, newest first. */
  public List<View> list(long ownerId) {
    return jdbc.sql("""
        SELECT id, name, prefix, created_at, expires_at, last_used_at FROM api_tokens
         WHERE user_id = :u AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC""").param("u", ownerId)
        .query((rs, i) -> new View(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6)))
        .list();
  }

  /** Revokes one of the caller's tokens. Unknown ids and other people's tokens are ignored alike. */
  public void revoke(long ownerId, long tokenId) {
    if (jdbc.sql("UPDATE api_tokens SET revoked_at = now() WHERE id = :i AND user_id = :u AND revoked_at IS NULL")
        .param("i", tokenId).param("u", ownerId).update() > 0) {
      audit.record(ownerId, "token.revoke", Long.toString(tokenId), null);
    }
  }

  /** The owner of a presented token, when it is well formed, live and the owner may still sign in. */
  public Optional<KbPrincipal> authenticate(String presented) {
    if (presented == null || !presented.startsWith(PREFIX) || presented.length() > 100) return Optional.empty();
    Optional<Long> owner = jdbc.sql("""
        UPDATE api_tokens SET last_used_at = now()
         WHERE token_hash = :h AND revoked_at IS NULL AND expires_at > now() RETURNING user_id""")
        .param("h", hash(presented)).query(Long.class).optional();
    return owner.flatMap(users::findById).filter(p -> p.isEnabled() && p.isAccountNonLocked());
  }
}
