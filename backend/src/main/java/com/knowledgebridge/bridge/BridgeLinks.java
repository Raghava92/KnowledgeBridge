package com.knowledgebridge.bridge;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.secret.SecretCipher;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Which chat account belongs to which person. A chat account asks for a code ({@code /kb link}); the person types that
 * code into KnowledgeBridge while signed in, which proves both sides. Nothing is trusted from chat profiles (an e-mail in
 * Slack can be anyone's). Codes are 10 minutes, single use, stored only as a hash. Also holds where notifications go.
 */
@Service
public class BridgeLinks {
  /** A linked chat account as its owner sees it. */
  public record Link(String provider, String displayName, String createdAt) {}

  /** Where notifications are mirrored for one person; the Teams URL itself is never returned. */
  public record Settings(boolean mirrorSlack, boolean teamsWorkflow) {}

  static final Set<String> PROVIDERS = Set.of("slack", "teams");
  static final int CODE_MINUTES = 10;
  private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  private static final SecureRandom RANDOM = new SecureRandom();

  private final JdbcClient jdbc;
  private final UserRepository users;
  private final SecretCipher cipher;
  private final AuditService audit;

  /** Plain wiring. */
  public BridgeLinks(JdbcClient jdbc, UserRepository users, SecretCipher cipher, AuditService audit) {
    this.jdbc = jdbc;
    this.users = users;
    this.cipher = cipher;
    this.audit = audit;
  }

  static String hash(String code) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
          .digest(code.replace("-", "").strip().toUpperCase(java.util.Locale.ROOT).getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** A new one-time code for a chat account, shown to it as XXXX-XXXX. Older codes of the same account stop working. */
  public String code(String provider, String externalId, String displayName) {
    if (!PROVIDERS.contains(provider) || externalId == null || externalId.isBlank() || externalId.length() > 200) {
      throw new IllegalArgumentException("account");
    }
    StringBuilder code = new StringBuilder();
    for (int i = 0; i < 8; i++) code.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
    jdbc.sql("DELETE FROM bridge_link_codes WHERE (provider = :p AND external_id = :e) OR expires_at < now()")
        .param("p", provider).param("e", externalId).update();
    jdbc.sql("INSERT INTO bridge_link_codes(code_hash, provider, external_id, display_name, expires_at) VALUES (:h, :p, :e, :d, :x)")
        .param("h", hash(code.toString())).param("p", provider).param("e", externalId)
        .param("d", displayName == null ? null : displayName.strip().substring(0, Math.min(120, displayName.strip().length())))
        .param("x", OffsetDateTime.now().plusMinutes(CODE_MINUTES)).update();
    return code.substring(0, 4) + "-" + code.substring(4);
  }

  /** Links the chat account behind a code to the signed-in person. Rejects unknown, used and expired codes alike. */
  @Transactional
  public Link redeem(KbPrincipal user, String code) {
    if (code == null || code.replace("-", "").strip().length() != 8) throw new IllegalArgumentException("code");
    var row = jdbc.sql("DELETE FROM bridge_link_codes WHERE code_hash = :h AND expires_at > now() RETURNING provider, external_id, display_name")
        .param("h", hash(code)).query((rs, i) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).optional()
        .orElseThrow(() -> new IllegalArgumentException("code"));
    jdbc.sql("DELETE FROM bridge_links WHERE provider = :p AND (user_id = :u OR external_id = :e)")
        .param("p", row[0]).param("u", user.id()).param("e", row[1]).update();
    jdbc.sql("INSERT INTO bridge_links(provider, external_id, user_id, display_name) VALUES (:p, :e, :u, :d)")
        .param("p", row[0]).param("e", row[1]).param("u", user.id()).param("d", row[2]).update();
    audit.record(user.id(), "bridge.link", row[0], row[2]);
    return links(user.id()).stream().filter(l -> l.provider().equals(row[0])).findFirst().orElseThrow();
  }

  /** The person a chat account is linked to, if that person may still sign in. */
  public Optional<KbPrincipal> person(String provider, String externalId) {
    return jdbc.sql("SELECT user_id FROM bridge_links WHERE provider = :p AND external_id = :e").param("p", provider)
        .param("e", externalId).query(Long.class).optional().flatMap(users::findById)
        .filter(p -> p.isEnabled() && p.isAccountNonLocked());
  }

  /** The chat account id of a person on one provider (for direct messages). */
  public Optional<String> externalId(String provider, long userId) {
    return jdbc.sql("SELECT external_id FROM bridge_links WHERE provider = :p AND user_id = :u").param("p", provider)
        .param("u", userId).query(String.class).optional();
  }

  /** The person's linked chat accounts. */
  public List<Link> links(long userId) {
    return jdbc.sql("SELECT provider, display_name, created_at FROM bridge_links WHERE user_id = :u ORDER BY provider").param("u", userId)
        .query((rs, i) -> new Link(rs.getString(1), rs.getString(2), rs.getString(3))).list();
  }

  /** Removes a link, from either side. */
  public void unlink(long userId, String provider) {
    if (jdbc.sql("DELETE FROM bridge_links WHERE provider = :p AND user_id = :u").param("p", provider).param("u", userId).update() > 0) {
      audit.record(userId, "bridge.unlink", provider, null);
    }
  }

  /** Removes the link of a chat account ({@code /kb unlink}). */
  public void unlinkAccount(String provider, String externalId) {
    person(provider, externalId).ifPresent(p -> unlink(p.id(), provider));
  }

  /** The person's mirroring settings. */
  public Settings settings(long userId) {
    return jdbc.sql("SELECT mirror_slack, teams_workflow_url IS NOT NULL FROM bridge_settings WHERE user_id = :u").param("u", userId)
        .query((rs, i) -> new Settings(rs.getBoolean(1), rs.getBoolean(2))).optional().orElse(new Settings(true, false));
  }

  /**
   * Saves mirroring settings. {@code teamsUrl} null keeps the stored one, "" removes it; otherwise it must be an HTTPS
   * Power Automate or Logic Apps Workflows URL, and it is stored encrypted because it works without any sign-in.
   */
  public Settings save(KbPrincipal user, boolean mirrorSlack, String teamsUrl) {
    if (teamsUrl != null && !teamsUrl.isBlank()) {
      if (!workflowUrl(teamsUrl.strip())) throw new IllegalArgumentException("teams-url");
      if (!cipher.available()) throw new com.knowledgebridge.access.Rejected("secret-key-missing");
    }
    jdbc.sql("""
        INSERT INTO bridge_settings(user_id, mirror_slack) VALUES (:u, :m)
        ON CONFLICT (user_id) DO UPDATE SET mirror_slack = EXCLUDED.mirror_slack, updated_at = now()""")
        .param("u", user.id()).param("m", mirrorSlack).update();
    if (teamsUrl != null) {
      if (teamsUrl.isBlank()) {
        jdbc.sql("UPDATE bridge_settings SET teams_workflow_url = NULL WHERE user_id = :u").param("u", user.id()).update();
      } else {
        jdbc.sql("UPDATE bridge_settings SET teams_workflow_url = :x WHERE user_id = :u")
            .param("x", cipher.encrypt(teamsUrl.strip(), "teams-workflow-" + user.id())).param("u", user.id()).update();
      }
      audit.record(user.id(), "bridge.teams-workflow", teamsUrl.isBlank() ? "removed" : "set", null);
    }
    return settings(user.id());
  }

  static boolean workflowUrl(String url) {
    try {
      java.net.URI uri = java.net.URI.create(url);
      String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(java.util.Locale.ROOT);
      return "https".equals(uri.getScheme()) && url.length() <= 2000
          && (host.endsWith(".logic.azure.com") || host.endsWith(".powerplatform.com") || host.endsWith(".powerautomate.com"));
    } catch (IllegalArgumentException e) {
      return false;
    }
  }

  /** The decrypted Teams Workflows URL, used only while sending. */
  Optional<String> teamsUrl(long userId) {
    return jdbc.sql("SELECT teams_workflow_url FROM bridge_settings WHERE user_id = :u AND teams_workflow_url IS NOT NULL")
        .param("u", userId).query((rs, i) -> rs.getBytes(1)).optional().map(b -> cipher.decrypt(b, "teams-workflow-" + userId));
  }
}
