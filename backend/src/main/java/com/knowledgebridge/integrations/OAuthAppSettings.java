package com.knowledgebridge.integrations;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.web.AppSettings;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * The sign-in applications an administrator registers inside the app (Plugins › a built-in plugin › Set up sign-in), so a
 * company uses its own Microsoft, Google, GitHub, Slack or Atlassian registration without editing server settings. A stored
 * application wins over the {@code KB_*_CLIENT_ID} and {@code KB_*_CLIENT_SECRET} settings. The secret is encrypted with
 * {@link SecretCipher} and never returned; key rotation re-wraps it ({@code secret/SecretRewrap.java}).
 */
@Component
public class OAuthAppSettings {
  /** The {@code app_settings} key holding every stored registration as JSON. */
  public static final String KEY = "plugin_oauth_apps";
  /** Each registration and the built-in plugins that share it, in the order administrators see them. */
  public static final Map<String, List<String>> VENDORS = vendors();
  /** The name each registration has on the provider's own site. */
  public static final Map<String, String> NAMES = Map.of("microsoft", "Microsoft 365", "google", "Google Workspace",
      "github", "GitHub", "slack", "Slack", "atlassian", "Atlassian");
  private static final Pattern CLIENT_ID = Pattern.compile("^[\\x21-\\x7E]{1,200}$");
  /** A Microsoft directory: a tenant GUID, a verified domain, or one of the multi-tenant names. */
  private static final Pattern DIRECTORY = Pattern.compile(
      "^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:[a-z0-9-]{1,63}\\.)+[a-z]{2,63}|organizations|common)$");

  /** A registration as the server uses it, with the secret decrypted. */
  public record Stored(String clientId, String clientSecret, String directory) {}

  /** What an administrator sends: a blank secret keeps the stored one; a blank directory means any work account. */
  public record Update(String clientId, String clientSecret, String directory) {
    /** Leaves the secret out, so a logged request never shows it. */
    @Override
    public String toString() {
      return "Update[clientId=" + clientId + ", clientSecret=hidden, directory=" + directory + "]";
    }
  }

  /** What an administrator sees about a stored registration: never the secret, only whether one is stored. */
  public record Summary(String clientId, boolean secretSet, String directory) {}

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final SecretCipher cipher;
  private final AuditService audit;

  /** Plain wiring. */
  public OAuthAppSettings(JdbcClient jdbc, ObjectMapper mapper, SecretCipher cipher, AuditService audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.cipher = cipher;
    this.audit = audit;
  }

  private static Map<String, List<String>> vendors() {
    Map<String, List<String>> out = new LinkedHashMap<>();
    out.put("microsoft", List.of("teams", "outlook", "onedrive"));
    out.put("google", List.of("drive", "gmail"));
    out.put("github", List.of("github"));
    out.put("slack", List.of("slack"));
    out.put("atlassian", List.of("confluence", "jira"));
    return Collections.unmodifiableMap(out);
  }

  /** The registration a built-in plugin signs in with, or null for one that needs no sign-in (REST / JSON). */
  public static String vendorOf(String provider) {
    for (Map.Entry<String, List<String>> vendor : VENDORS.entrySet()) if (vendor.getValue().contains(provider)) return vendor.getKey();
    return null;
  }

  /** The stored registration with its secret decrypted; empty when none is stored or the key to read it is missing. */
  public Optional<Stored> find(String vendor) {
    JsonNode node = all().path(vendor);
    String clientId = node.path("clientId").asText("");
    String secret = node.path("secret").asText("");
    if (clientId.isEmpty() || secret.isEmpty() || !cipher.available()) return Optional.empty();
    try {
      String plain = cipher.decrypt(Base64.getDecoder().decode(secret), owner(vendor));
      return Optional.of(new Stored(clientId, plain, node.path("directory").asText("")));
    } catch (RuntimeException unreadable) {
      return Optional.empty();
    }
  }

  /** The stored registration without its secret, for the settings screen; empty when none is stored. */
  public Optional<Summary> summary(String vendor) {
    JsonNode node = all().path(vendor);
    if (!node.isObject()) return Optional.empty();
    return Optional.of(new Summary(node.path("clientId").asText(""), !node.path("secret").asText("").isEmpty(),
        node.path("directory").asText("")));
  }

  /**
   * Stores one registration. Rejects an unknown vendor, a malformed client ID or Microsoft directory, a missing secret on a
   * new registration, and any secret when no encryption key is configured.
   */
  public void save(KbPrincipal actor, String vendor, Update update) {
    if (!VENDORS.containsKey(vendor) || update == null) throw new Rejected("vendor");
    ObjectNode all = all();
    ObjectNode node = all.path(vendor).isObject() ? (ObjectNode) all.get(vendor) : mapper.createObjectNode();
    String clientId = update.clientId() == null ? "" : update.clientId().strip();
    if (!CLIENT_ID.matcher(clientId).matches()) throw new Rejected("client-id");
    String directory = update.directory() == null ? "" : update.directory().strip().toLowerCase(Locale.ROOT);
    if (!"microsoft".equals(vendor)) directory = "";
    if (!directory.isEmpty() && !DIRECTORY.matcher(directory).matches()) throw new Rejected("directory");
    String secret = update.clientSecret() == null ? "" : update.clientSecret().strip();
    if (secret.length() > 500) throw new Rejected("client-secret");
    if (secret.isEmpty() && node.path("secret").asText("").isEmpty()) throw new Rejected("client-secret");
    if (!cipher.available()) throw new Rejected("secret-key-missing");
    node.put("clientId", clientId);
    node.put("directory", directory);
    if (!secret.isEmpty()) node.put("secret", Base64.getEncoder().encodeToString(cipher.encrypt(secret, owner(vendor))));
    all.set(vendor, node);
    AppSettings.put(jdbc, KEY, all.toString());
    audit.record(actor.id(), "plugin.signin-app.save", vendor, null);
  }

  /** Removes a stored registration; the server settings, if any, apply again. */
  public void clear(KbPrincipal actor, String vendor) {
    if (!VENDORS.containsKey(vendor)) throw new Rejected("vendor");
    ObjectNode all = all();
    if (all.remove(vendor) == null) return;
    AppSettings.put(jdbc, KEY, all.toString());
    audit.record(actor.id(), "plugin.signin-app.remove", vendor, null);
  }

  private static String owner(String vendor) {
    return "plugin-app:" + vendor;
  }

  private ObjectNode all() {
    try {
      JsonNode node = mapper.readTree(AppSettings.get(jdbc, KEY).orElse("{}"));
      return node.isObject() ? (ObjectNode) node : mapper.createObjectNode();
    } catch (JacksonException unreadable) {
      return mapper.createObjectNode();
    }
  }
}
