package com.knowledgebridge.integrations;

import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.appearance.AppearanceService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.integrations.OAuthApps.App;
import com.knowledgebridge.integrations.OAuthApps.Token;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.web.NotFoundException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Plugin settings and account connections for all five providers. Only administrators connect an account, because a
 * workspace sync needs exactly one; tokens (and refresh tokens) are stored encrypted, refreshed shortly before they expire,
 * and never returned. A provider can connect only when its OAuth application is configured on the server.
 */
@Service
public class IntegrationService {
  public static final String GITHUB = "github";
  static final Map<String, String> NAMES = new LinkedHashMap<>();

  static {
    NAMES.put("teams", "Microsoft Teams");
    NAMES.put("slack", "Slack");
    NAMES.put("github", "GitHub");
    NAMES.put("confluence", "Confluence");
    NAMES.put("jira", "Jira");
    NAMES.put("drive", "Google Drive");
    NAMES.put("gmail", "Gmail");
    NAMES.put("outlook", "Outlook mail");
    NAMES.put("onedrive", "OneDrive and SharePoint");
    NAMES.put("rest", "REST / JSON connectors");
  }

  /** The display name of a provider ("Microsoft Teams"), or the provider id when it is not known. */
  public static String label(String provider) {
    return NAMES.getOrDefault(provider, provider);
  }

  public record Connection(String status, String accountLabel) {}

  /**
   * nullable fields (lastSyncedAt, groupId, message) are kept as JSON null: the frontend schema accepts them. {@code signIn}
   * says whether people can connect their own account: "ready" (the OAuth application is configured on this server),
   * "missing" (it is not, so Connect would fail) or "none" (the plugin needs no personal sign-in).
   */
  public record View(String provider, String name, List<String> scopes, String syncPolicy, boolean enabled,
      Connection connection, String status, String lastSyncedAt, String groupId, String message, int failureStreak,
      String retryAfter, String icon, Map<String, String> sourceGroups, String active, String signIn) {}

  /** One sync run as the plugin's history shows it, with the sources or items it could not read. */
  public record Run(long id, String trigger, String startedAt, String finishedAt, String outcome, int created, int updated,
      int unchanged, int removed, int skippedSources, List<RunFailure> failures) {}

  /** A source (item null) or one item a run could not read, with the provider's stable error code. */
  public record RunFailure(String source, String item, String code) {}

  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final SecretCipher cipher;
  private final OAuthApps apps;
  private final Map<String, SourceFetcher> fetchers;
  private final AuditService audit;
  private final String publicUrl;
  private final AppearanceService appearance;

  public IntegrationService(JdbcClient jdbc, ObjectMapper mapper, SecretCipher cipher, OAuthApps apps, List<SourceFetcher> fetchers,
      AuditService audit, @Value("${KB_PUBLIC_URL:http://localhost:5173}") String publicUrl, AppearanceService appearance) {
    this.jdbc = jdbc;
    this.appearance = appearance;
    this.mapper = mapper;
    this.cipher = cipher;
    this.apps = apps;
    this.fetchers = fetchers.stream().collect(Collectors.toMap(SourceFetcher::provider, Function.identity()));
    this.audit = audit;
    this.publicUrl = publicUrl.strip().replaceAll("/+$", "");
  }

  public static String known(String provider) {
    if (!NAMES.containsKey(provider)) throw new NotFoundException();
    return provider;
  }

  public String redirectUri(String provider) {
    return publicUrl + "/api/integrations/" + provider + "/callback";
  }

  SourceFetcher fetcher(String provider) {
    SourceFetcher fetcher = fetchers.get(provider);
    if (fetcher == null) throw new Rejected("provider-unavailable");
    return fetcher;
  }

  // ---- settings -----------------------------------------------------------------------------------------------

  /**
   * Every plugin for an administrator; for everyone else only the plugins an administrator has switched on, since
   * people may connect their own account to those but manage nothing else.
   */
  public List<View> list(KbPrincipal viewer) {
    Map<String, AppearanceService.Look> looks = appearance.all(AppearanceService.Kind.PLUGIN);
    boolean admin = viewer != null && viewer.isAdmin();
    // Built-in plugins in Trash, or deleted for good, are not listed.
    java.util.Set<String> hidden = new java.util.HashSet<>(jdbc.sql(
        "SELECT key FROM plugin_profiles WHERE NOT custom AND (trashed_at IS NOT NULL OR removed)").query(String.class).list());
    return NAMES.keySet().stream().filter(provider -> !hidden.contains(provider)).map(provider -> view(provider, viewer, looks))
        .filter(view -> admin || view.enabled()).toList();
  }

  public View view(String provider, KbPrincipal viewer) {
    return view(provider, viewer, appearance.all(AppearanceService.Kind.PLUGIN));
  }

  private View view(String provider, KbPrincipal viewer, Map<String, AppearanceService.Look> looks) {
    var row = jdbc.sql("""
        SELECT enabled, scopes, sync_policy, group_id, sync_user_id, sync_status, last_synced_at, last_error, failure_streak,
               CASE WHEN retry_after > now() THEN retry_after END, source_groups::text
          FROM integrations WHERE provider = :p""").param("p", provider)
        .query((rs, i) -> new Object[] {rs.getBoolean(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5),
            rs.getString(6), rs.getObject(7, OffsetDateTime.class), rs.getString(8), rs.getInt(9),
            rs.getObject(10, OffsetDateTime.class), rs.getString(11)}).optional().orElse(null);
    List<String> scopes = List.of();
    if (row != null) {
      try {
        scopes = mapper.readValue((String) row[1], new TypeReference<List<String>>() {});
      } catch (JacksonException e) {
        scopes = List.of();
      }
    }
    Long syncUser = row == null || row[4] == null ? null : ((Number) row[4]).longValue();
    boolean fed = syncUser != null && hasConnection(provider, syncUser);
    String sync = row == null ? "idle" : (String) row[5];
    String status = "syncing".equals(sync) ? "syncing" : "error".equals(sync) ? "error" : fed ? "connected" : "not-connected";
    Connection own = viewer == null ? new Connection("not-connected", null) : connectionOf(provider, viewer.id());
    OffsetDateTime last = row == null ? null : (OffsetDateTime) row[6];
    AppearanceService.Look look = looks.get(provider);
    String name = look != null && look.name() != null ? look.name() : NAMES.get(provider);
    return new View(provider, name, scopes, row == null ? "manual" : (String) row[2],
        row != null && (Boolean) row[0], own, status, last == null ? null : last.toInstant().toString(),
        row == null ? null : (String) row[3], "error".equals(sync) && row != null ? (String) row[7] : null,
        row == null ? 0 : (Integer) row[8], row == null || row[9] == null ? null : ((OffsetDateTime) row[9]).toInstant().toString(),
        look == null ? null : look.icon(), sourceGroups(row), activeConnection(provider), signIn(provider));
  }

  private String signIn(String provider) {
    App app = apps.app(provider);
    return app == null ? "none" : app.configured() ? "ready" : "missing";
  }

  /** The plugin's last {@code limit} sync runs, newest first, each with what it could not read. */
  public List<Run> runs(String provider, int limit) {
    known(provider);
    List<Run> runs = jdbc.sql("""
        SELECT id, trigger, started_at, finished_at, outcome, created, updated, unchanged, removed, skipped_sources
          FROM integration_runs WHERE provider = :p ORDER BY started_at DESC, id DESC LIMIT :n""")
        .param("p", provider).param("n", Math.max(1, Math.min(limit, 50)))
        .query((rs, i) -> {
          OffsetDateTime done = rs.getObject(4, OffsetDateTime.class);
          return new Run(rs.getLong(1), rs.getString(2), rs.getObject(3, OffsetDateTime.class).toInstant().toString(),
              done == null ? null : done.toInstant().toString(), rs.getString(5), rs.getInt(6), rs.getInt(7), rs.getInt(8),
              rs.getInt(9), rs.getInt(10), new java.util.ArrayList<>());
        }).list();
    for (Run run : runs) {
      run.failures().addAll(jdbc.sql("SELECT source, item, code FROM integration_run_failures WHERE run_id = :r ORDER BY id LIMIT 100")
          .param("r", run.id()).query((rs, i) -> new RunFailure(rs.getString(1), rs.getString(2), rs.getString(3))).list());
    }
    return runs;
  }

  private boolean hasConnection(String provider, long userId) {
    if ("rest".equals(provider)) return true; // no personal account: each connector has its own key
    return jdbc.sql("SELECT EXISTS (SELECT 1 FROM integration_connections WHERE provider = :p AND user_id = :u)")
        .param("p", provider).param("u", userId).query(Boolean.class).single();
  }

  private Connection connectionOf(String provider, long userId) {
    if ("rest".equals(provider)) return new Connection("connected", "Keys are set per REST connector");
    return jdbc.sql("SELECT account_label FROM integration_connections WHERE provider = :p AND user_id = :u")
        .param("p", provider).param("u", userId).query((rs, i) -> new Connection("connected", rs.getString(1))).optional()
        .orElse(new Connection("not-connected", null));
  }

  public View saveDraft(KbPrincipal actor, String provider, List<String> scopes, String syncPolicy, String groupId) {
    return saveDraft(actor, provider, scopes, syncPolicy, groupId, null);
  }

  /**
   * Saves what a plugin syncs. {@code sourceGroups} (null keeps the stored map) sends a source to its own access group;
   * every group named must exist, and only sources in {@code scopes} can be mapped.
   */
  public View saveDraft(KbPrincipal actor, String provider, List<String> scopes, String syncPolicy, String groupId,
      Map<String, String> sourceGroups) {
    known(provider);
    List<String> clean = scopes == null ? List.of() : scopes.stream().map(String::strip).toList();
    if (clean.size() > 100 || clean.stream().anyMatch(s -> s.isEmpty() || s.length() > 200)
        || !List.of("manual", "hourly", "daily").contains(syncPolicy)) {
      throw new IllegalArgumentException("integration");
    }
    String group = groupId == null || groupId.isBlank() ? null : groupId;
    if (group != null && !groupExists(group)) throw new Rejected("unknown-group");
    Map<String, String> mapped = new java.util.TreeMap<>();
    if (sourceGroups != null) {
      for (Map.Entry<String, String> entry : sourceGroups.entrySet()) {
        String target = entry.getValue() == null ? "" : entry.getValue().strip();
        if (target.isEmpty()) continue;
        if (!clean.contains(entry.getKey()) || !groupExists(target)) throw new Rejected("unknown-group");
        mapped.put(entry.getKey(), target);
      }
    }
    try {
      if (sourceGroups != null) {
        jdbc.sql("""
            INSERT INTO integrations(provider, source_groups) VALUES (:p, CAST(:m AS jsonb))
            ON CONFLICT (provider) DO UPDATE SET source_groups = EXCLUDED.source_groups""")
            .param("p", provider).param("m", mapper.writeValueAsString(mapped)).update();
      }
      jdbc.sql("""
          INSERT INTO integrations(provider, scopes, sync_policy, group_id) VALUES (:p, :s, :y, :g)
          ON CONFLICT (provider) DO UPDATE SET scopes = EXCLUDED.scopes, sync_policy = EXCLUDED.sync_policy,
                 group_id = EXCLUDED.group_id, updated_at = now()""")
          .param("p", provider).param("s", mapper.writeValueAsString(clean)).param("y", syncPolicy).param("g", group).update();
    } catch (JacksonException e) {
      throw new IllegalArgumentException("integration");
    }
    audit.record(actor.id(), "integration.configure", provider, "group=" + group + " schedule=" + syncPolicy + " sources=" + clean.size());
    return view(provider, actor);
  }

  private boolean groupExists(String group) {
    return jdbc.sql("SELECT count(*) FROM access_groups WHERE id = :g AND deleted_at IS NULL").param("g", group)
        .query(Long.class).single() > 0;
  }

  private Map<String, String> sourceGroups(Object[] row) {
    if (row == null || row[10] == null) return Map.of();
    try {
      return mapper.readValue((String) row[10], new TypeReference<Map<String, String>>() {});
    } catch (JacksonException e) {
      return Map.of();
    }
  }

  /** "api" (the plugin syncs) or "mcp" (the assistant uses its MCP server instead). */
  private String activeConnection(String provider) {
    return jdbc.sql("SELECT active FROM plugin_profiles WHERE key = :p").param("p", provider).query(String.class).optional()
        .orElse("api");
  }

  public View setEnabled(KbPrincipal actor, String provider, boolean enabled) {
    known(provider);
    jdbc.sql("""
        INSERT INTO integrations(provider, enabled) VALUES (:p, :e)
        ON CONFLICT (provider) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()""")
        .param("p", provider).param("e", enabled).update();
    audit.record(actor.id(), enabled ? "integration.enable" : "integration.disable", provider, null);
    return view(provider, actor);
  }

  // ---- connection ---------------------------------------------------------------------------------------------

  /**
   * Starts the OAuth web flow and returns the provider URL the browser must open. An administrator may connect any plugin;
   * anyone else only a plugin an administrator switched on, and only their own account.
   */
  public String startConnect(KbPrincipal actor, String provider) {
    known(provider);
    if (!actor.isAdmin() && !switchedOn(provider)) throw new Rejected("plugin-off");
    fetcher(provider);
    App app = apps.app(provider);
    if (app == null || !app.configured()) throw new Rejected("provider-not-configured");
    if (!cipher.available()) throw new Rejected("secret-storage-unavailable");
    jdbc.sql("DELETE FROM integration_oauth_states WHERE expires_at < now()").update();
    String state = random();
    String verifier = random();
    jdbc.sql("""
        INSERT INTO integration_oauth_states(state, provider, user_id, verifier, expires_at)
        VALUES (:s, :p, :u, :v, now() + interval '10 minutes')""")
        .param("s", state).param("p", provider).param("u", actor.id()).param("v", verifier).update();
    return apps.authorizeUrl(app, redirectUri(provider), state, challenge(verifier));
  }

  /** Finishes the flow. The state is consumed whatever happens next; a replayed or foreign state is refused. */
  public void completeConnect(KbPrincipal actor, String provider, String code, String state) {
    known(provider);
    SourceFetcher fetcher = fetcher(provider);
    App app = apps.app(provider);
    String verifier = jdbc.sql("""
        DELETE FROM integration_oauth_states WHERE state = :s AND provider = :p AND user_id = :u AND expires_at > now()
        RETURNING verifier""").param("s", state == null ? "" : state).param("p", provider).param("u", actor.id())
        .query(String.class).optional().orElseThrow(() -> new Rejected("invalid-state"));
    if (code == null || code.isBlank() || code.length() > 2048 || app == null || !app.configured()) throw new Rejected("exchange-failed");
    Token token;
    try {
      token = apps.exchange(app, code, redirectUri(provider), verifier);
    } catch (ProviderError e) {
      throw new Rejected("exchange-failed");
    }
    String label;
    try {
      label = fetcher.accountLabel(token.accessToken(), token.raw());
    } catch (ProviderError e) {
      label = null;
    }
    store(provider, actor.id(), token, label);
    audit.record(actor.id(), "integration.connect", provider, label);
    // Only an administrator's account ever feeds the shared sync: a person's own connection stays their own.
    if (!actor.isAdmin()) return;
    // The first administrator to connect feeds the sync; a later connection replaces a missing one.
    jdbc.sql("""
        INSERT INTO integrations(provider, sync_user_id) VALUES (:p, :u)
        ON CONFLICT (provider) DO UPDATE SET updated_at = now(),
               sync_user_id = CASE WHEN integrations.sync_user_id IS NULL
                                    OR NOT EXISTS (SELECT 1 FROM integration_connections c WHERE c.provider = :p AND c.user_id = integrations.sync_user_id)
                                   THEN :u ELSE integrations.sync_user_id END,
               sync_status = CASE WHEN integrations.sync_status = 'error' THEN 'idle' ELSE integrations.sync_status END,
               last_error = CASE WHEN integrations.sync_status = 'error' THEN NULL ELSE integrations.last_error END""")
        .param("p", provider).param("u", actor.id()).update();
  }

  private boolean switchedOn(String provider) {
    return jdbc.sql("SELECT enabled FROM integrations WHERE provider = :p").param("p", provider).query(Boolean.class).optional()
        .orElse(false);
  }

  private void store(String provider, long userId, Token token, String label) {
    jdbc.sql("""
        INSERT INTO integration_connections(provider, user_id, token, refresh_token, expires_at, account_label)
        VALUES (:p, :u, :t, :r, :x, :l)
        ON CONFLICT (provider, user_id) DO UPDATE SET token = EXCLUDED.token, refresh_token = EXCLUDED.refresh_token,
               expires_at = EXCLUDED.expires_at, account_label = COALESCE(EXCLUDED.account_label, integration_connections.account_label),
               connected_at = now()""")
        .param("p", provider).param("u", userId).param("t", cipher.encrypt(token.accessToken(), owner(provider, userId)))
        .param("r", token.refreshToken() == null ? null : cipher.encrypt(token.refreshToken(), owner(provider, userId) + "-refresh"))
        .param("x", token.expiresAt() == null ? null : Timestamp.from(token.expiresAt())).param("l", label).update();
  }

  public void disconnect(KbPrincipal actor, String provider) {
    known(provider);
    jdbc.sql("DELETE FROM integration_connections WHERE provider = :p AND user_id = :u").param("p", provider).param("u", actor.id()).update();
    jdbc.sql("""
        UPDATE integrations SET sync_user_id = NULL, sync_status = 'idle', last_error = NULL, updated_at = now()
         WHERE provider = :p AND sync_user_id = :u""").param("p", provider).param("u", actor.id()).update();
    audit.record(actor.id(), "integration.disconnect", provider, null);
  }

  /**
   * The stored access token for a user, decrypted for one call and refreshed first when it expires within a minute.
   * Empty when not connected. A token that cannot be refreshed (revoked, expired refresh token) is an "unauthorized" error.
   */
  Optional<String> token(String provider, long userId) {
    if ("rest".equals(provider)) return Optional.of(""); // each REST connector carries its own encrypted key
    var row = jdbc.sql("SELECT token, refresh_token, expires_at FROM integration_connections WHERE provider = :p AND user_id = :u")
        .param("p", provider).param("u", userId)
        .query((rs, i) -> new Object[] {rs.getBytes(1), rs.getBytes(2), rs.getObject(3, OffsetDateTime.class)}).optional().orElse(null);
    if (row == null) return Optional.empty();
    OffsetDateTime expires = (OffsetDateTime) row[2];
    if (expires == null || expires.toInstant().isAfter(Instant.now().plusSeconds(60))) {
      return Optional.of(cipher.decrypt((byte[]) row[0], owner(provider, userId)));
    }
    if (row[1] == null) throw new ProviderError("unauthorized");
    App app = apps.app(provider);
    if (app == null || !app.configured()) throw new ProviderError("unauthorized");
    String oldRefresh = cipher.decrypt((byte[]) row[1], owner(provider, userId) + "-refresh");
    Token refreshed = apps.refresh(app, oldRefresh);
    // Providers that rotate refresh tokens return a new one; otherwise the old one stays valid.
    Token toStore = refreshed.refreshToken() != null ? refreshed : new Token(refreshed.accessToken(), oldRefresh, refreshed.expiresAt(), refreshed.raw());
    store(provider, userId, toStore, null);
    return Optional.of(refreshed.accessToken());
  }

  private static String owner(String provider, long userId) {
    return "integration-" + provider + "-" + userId;
  }

  private static String random() {
    byte[] bytes = new byte[32];
    RANDOM.nextBytes(bytes);
    return B64.encodeToString(bytes);
  }

  public static String challenge(String verifier) {
    try {
      return B64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 unavailable");
    }
  }
}
