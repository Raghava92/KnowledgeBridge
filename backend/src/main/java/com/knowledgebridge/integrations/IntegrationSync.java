package com.knowledgebridge.integrations;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.integrations.SourceFetcher.Item;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * The sync engine shared by every plugin. A provider's {@link SourceFetcher} lists the items of each configured source; the
 * engine mirrors them into one knowledge group as note-type items keyed {@code source:itemId} with the provider's version
 * string, so an unchanged item is never fetched or re-indexed again, and a source whose fingerprint is unchanged since the
 * last good run is not even listed. Items that disappeared (or whose source left the plugin scopes) are removed, except
 * when their source or the item itself could not be read in this run: a failure never deletes anything. Items an
 * administrator moved to Trash are not brought back. One sync runs at a time; a crash while syncing is reset on startup.
 * Every run is recorded with its counts and the sources or items it could not read. A rate limit pauses scheduled syncs
 * until the provider's Retry-After has passed, and a refused connection or two failed runs in a row notify every
 * administrator once an hour.
 */
@Service
public class IntegrationSync implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(IntegrationSync.class);
  /** Wait after a rate limit that named no Retry-After. */
  static final long DEFAULT_BACKOFF_SECONDS = 900;
  /** Failed runs in a row before administrators are told. */
  static final int ALERT_STREAK = 2;

  /** A source or item one run could not read: the item is null when the whole source failed. */
  public record Failure(String source, String item, String code) {}

  /** What one run did, for the run history, the audit trail and tests. */
  public record Result(int created, int updated, int removed, int failed, boolean truncated, int unchanged,
      int skippedSources, List<Failure> failures) {
    public Result(int created, int updated, int removed, int failed, boolean truncated) {
      this(created, updated, removed, failed, truncated, 0, 0, List.of());
    }
  }

  /** Stops the whole run (authorization problems and rate limits make every further call pointless). */
  private static final class Abort extends RuntimeException {
    final String code;
    final long retryAfterSeconds;

    Abort(String code) {
      this(code, 0);
    }

    Abort(String code, long retryAfterSeconds) {
      super(code, null, false, false);
      this.code = code;
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }

  private record Existing(UUID id, String version, String group, boolean trashed) {}

  /** A plugin's sync settings; {@code sourceGroups} sends a source to its own access group instead of {@code groupId}. */
  private record Config(List<String> scopes, String groupId, Long syncUser, Map<String, String> fingerprints,
      Map<String, String> sourceGroups) {
    /** The group a source's items go to, or null when it has none (that source is then not synced: default deny). */
    String groupFor(String source) {
      String own = sourceGroups.get(source);
      return own != null ? own : groupId;
    }
  }

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final IntegrationService integrations;
  private final Map<String, SourceFetcher> fetchers;
  private final IngestionService ingestion;
  private final AuditService audit;
  private final ExecutorService executor = Executors.newSingleThreadExecutor(runnable -> {
    Thread thread = new Thread(runnable, "integration-sync");
    thread.setDaemon(true);
    return thread;
  });

  public IntegrationSync(JdbcClient jdbc, ObjectMapper mapper, IntegrationService integrations, List<SourceFetcher> fetchers,
      IngestionService ingestion, AuditService audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.integrations = integrations;
    this.fetchers = fetchers.stream().collect(Collectors.toMap(SourceFetcher::provider, Function.identity(), (a, b) -> a, LinkedHashMap::new));
    this.ingestion = ingestion;
    this.audit = audit;
  }

  /** A sync interrupted by a restart would otherwise stay "syncing" forever. */
  @Override
  public void run(ApplicationArguments args) {
    jdbc.sql("UPDATE integrations SET sync_status = 'idle' WHERE sync_status = 'syncing'").update();
    jdbc.sql("UPDATE integration_runs SET finished_at = now(), outcome = 'interrupted' WHERE finished_at IS NULL").update();
  }

  /** Validates that a sync can start and queues it. Throws Rejected with a stable reason otherwise. */
  public void start(String provider, long actorId) {
    start(provider, actorId, "manual");
  }

  private void start(String provider, long actorId, String trigger) {
    IntegrationService.known(provider);
    if (!fetchers.containsKey(provider)) throw new Rejected("provider-unavailable");
    var cfg = config(provider);
    if (cfg == null || (cfg.groupId == null && cfg.sourceGroups.isEmpty())) throw new Rejected("choose-group");
    if (mcpActive(provider)) throw new Rejected("mcp-active");
    if (cfg.scopes.isEmpty()) throw new Rejected("choose-sources");
    long user = cfg.syncUser != null ? cfg.syncUser : actorId;
    try {
      if (integrations.token(provider, user).isEmpty()) throw new Rejected("not-connected");
    } catch (ProviderError e) {
      throw new Rejected("not-connected");
    }
    if (jdbc.sql("""
        UPDATE integrations SET sync_status = 'syncing', last_error = NULL, last_attempt_at = now(), sync_user_id = :u
         WHERE provider = :p AND sync_status <> 'syncing'""").param("u", user).param("p", provider).update() == 0) {
      throw new Rejected("sync-running");
    }
    long run = jdbc.sql("INSERT INTO integration_runs(provider, trigger) VALUES (:p, :t) RETURNING id")
        .param("p", provider).param("t", trigger).query(Long.class).single();
    executor.submit(() -> execute(provider, run));
  }

  /** Every five minutes: starts plugins whose schedule is due and whose rate-limit pause has passed. */
  @Scheduled(initialDelay = 120_000, fixedDelay = 300_000)
  public void tick() {
    for (String provider : fetchers.keySet()) {
      var due = jdbc.sql("""
          SELECT sync_user_id FROM integrations
           WHERE provider = :p AND enabled AND group_id IS NOT NULL AND sync_user_id IS NOT NULL AND sync_status <> 'syncing'
             AND scopes <> '[]' AND sync_policy IN ('hourly', 'daily') AND (retry_after IS NULL OR retry_after <= now())
             AND (last_attempt_at IS NULL
               OR last_attempt_at < now() - CASE sync_policy WHEN 'hourly' THEN interval '1 hour' ELSE interval '1 day' END)""")
          .param("p", provider).query(Long.class).optional();
      if (due.isPresent()) {
        try {
          start(provider, due.get(), "scheduled");
        } catch (Rejected e) {
          log.info("Scheduled {} sync not started: {}", provider, e.getMessage());
        }
      }
    }
  }

  /** True when an administrator made this plugin's MCP connection the active one: it then does not sync. */
  private boolean mcpActive(String provider) {
    return jdbc.sql("SELECT count(*) FROM plugin_profiles WHERE key = :p AND active = 'mcp'").param("p", provider)
        .query(Long.class).single() > 0;
  }

  private Config config(String provider) {
    return jdbc.sql("SELECT scopes, group_id, sync_user_id, fingerprints::text, source_groups::text FROM integrations"
        + " WHERE provider = :p").param("p", provider)
        .query((rs, i) -> {
          Map<String, String> prints = new HashMap<>();
          Map<String, String> groups = new HashMap<>();
          List<String> scopes = List.of();
          try {
            scopes = mapper.readValue(rs.getString(1), new TypeReference<List<String>>() {});
            String raw = rs.getString(4);
            if (raw != null) prints.putAll(mapper.readValue(raw, new TypeReference<Map<String, String>>() {}));
            String mapped = rs.getString(5);
            if (mapped != null) groups.putAll(mapper.readValue(mapped, new TypeReference<Map<String, String>>() {}));
          } catch (tools.jackson.core.JacksonException e) {
            log.warn("Unreadable {} plugin settings", provider);
          }
          return new Config(scopes, rs.getString(2), (Long) rs.getObject(3), prints, groups);
        }).optional().orElse(null);
  }

  void execute(String provider, long run) {
    String outcome = null;
    Result result = null;
    long wait = 0;
    try {
      result = sync(provider);
      outcome = result.failed() > 0 ? "source-failed" : null;
      audit.record(null, "integration.sync", provider, result.created() + " created, " + result.updated() + " updated, "
          + result.unchanged() + " unchanged, " + result.removed() + " removed, " + result.failed() + " failed"
          + (result.truncated() ? ", listing truncated" : ""));
    } catch (Abort e) {
      outcome = e.code;
      wait = "rate-limited".equals(e.code) ? (e.retryAfterSeconds > 0 ? e.retryAfterSeconds : DEFAULT_BACKOFF_SECONDS) : 0;
      audit.record(null, "integration.sync", provider, "stopped: " + e.code);
    } catch (RuntimeException e) {
      log.error("{} sync failed", provider, e);
      outcome = "internal-error";
    }
    finish(provider, run, outcome, result, wait);
  }

  /** Records the run, the plugin's status and failure streak, a rate-limit pause, and alerts administrators when due. */
  private void finish(String provider, long run, String outcome, Result result, long waitSeconds) {
    Result r = result == null ? new Result(0, 0, 0, 0, false) : result;
    jdbc.sql("""
        UPDATE integration_runs SET finished_at = now(), outcome = :o, created = :c, updated = :u, unchanged = :n, removed = :r,
               skipped_sources = :s, failed = :f WHERE id = :id""")
        .param("o", outcome == null ? "ok" : outcome).param("c", r.created()).param("u", r.updated()).param("n", r.unchanged())
        .param("r", r.removed()).param("s", r.skippedSources()).param("f", r.failures().size()).param("id", run).update();
    for (Failure failure : r.failures()) {
      jdbc.sql("INSERT INTO integration_run_failures(run_id, source, item, code) VALUES (:r, :s, :i, :c)")
          .param("r", run).param("s", failure.source()).param("i", failure.item()).param("c", failure.code()).update();
    }
    if (outcome == null) {
      jdbc.sql("""
          UPDATE integrations SET sync_status = 'idle', last_error = NULL, last_synced_at = now(), failure_streak = 0, retry_after = NULL
           WHERE provider = :p""").param("p", provider).update();
      return;
    }
    int streak = jdbc.sql("""
        UPDATE integrations SET sync_status = 'error', last_error = :e,
               last_synced_at = CASE WHEN :e = 'source-failed' THEN now() ELSE last_synced_at END,
               failure_streak = failure_streak + 1,
               retry_after = CASE WHEN :w > 0 THEN now() + make_interval(secs => :w) ELSE retry_after END
         WHERE provider = :p RETURNING failure_streak""").param("e", outcome).param("w", waitSeconds).param("p", provider)
        .query(Integer.class).optional().orElse(0);
    if ("unauthorized".equals(outcome) || streak == ALERT_STREAK) alertAdmins(provider, outcome, streak);
  }

  /** One system notice per administrator, at most once an hour per plugin, naming the problem and where to fix it. */
  private void alertAdmins(String provider, String outcome, int streak) {
    String name = IntegrationService.label(provider);
    String title = "unauthorized".equals(outcome) ? name + " needs to be connected again"
        : name + " sync failed " + streak + " times in a row";
    String body = switch (outcome) {
      case "unauthorized" -> "The provider refused the saved sign-in. Open Plugins and connect the account again.";
      case "rate-limited" -> "The provider is limiting requests. Syncing resumes automatically when it allows.";
      case "source-failed" -> "Some sources could not be read. Open Plugins, Configure, to see which.";
      default -> "Open Plugins to see the last run.";
    };
    String tag = "plugin-" + provider;
    jdbc.sql("""
        INSERT INTO notifications(id, user_id, kind, title, body, tag, meta)
        SELECT gen_random_uuid(), u.id, 'system', :t, :b, :tag, jsonb_build_object('link', '/plugins', 'linkTitle', 'Plugins')
          FROM users u
         WHERE u.role = 'ADMIN' AND u.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM notifications n
                            WHERE n.user_id = u.id AND n.tag = :tag AND n.created_at > now() - interval '55 minutes')""")
        .param("t", title).param("b", body).param("tag", tag).update();
  }

  /** Runs one sync; public so tests can drive it without the executor. */
  public Result sync(String provider) {
    try {
      return syncSources(provider);
    } finally {
      ApiHttp.unrestrict(); // the per-source host limit (S8) never outlives the sync
    }
  }

  private Result syncSources(String provider) {
    SourceFetcher fetcher = fetchers.get(provider);
    var cfg = config(provider);
    if (fetcher == null || cfg == null || cfg.syncUser == null) throw new Abort("not-connected");
    String token;
    try {
      token = integrations.token(provider, cfg.syncUser).orElseThrow(() -> new Abort("not-connected"));
    } catch (ProviderError e) {
      throw new Abort(e.code(), e.retryAfterSeconds());
    }
    Map<String, Existing> existing = new HashMap<>();
    jdbc.sql("SELECT id, external_key, external_sha, group_id, deleted_at IS NOT NULL FROM documents WHERE external_provider = :p")
        .param("p", provider).query((rs, i) -> {
          existing.put(rs.getString(2), new Existing(rs.getObject(1, UUID.class), rs.getString(3), rs.getString(4), rs.getBoolean(5)));
          return null;
        }).list();
    Set<String> keep = new HashSet<>();
    Map<String, String> prints = new HashMap<>();
    List<Failure> failures = new ArrayList<>();
    int created = 0;
    int updated = 0;
    int unchanged = 0;
    int skipped = 0;
    for (String raw : cfg.scopes) {
      if (!fetcher.validSource(raw)) {
        failures.add(new Failure(raw, null, "invalid-source"));
        continue;
      }
      String source = fetcher.normalize(raw);
      ApiHttp.restrictTo(fetcher.hosts(source));
      String group = cfg.groupFor(source);
      if (group == null) {
        failures.add(new Failure(source, null, "no-group"));
        continue;
      }
      try {
        String print = fingerprint(fetcher, token, source);
        boolean sameGroup = existing.entrySet().stream().filter(e -> e.getKey().startsWith(source + ":"))
            .allMatch(e -> group.equals(e.getValue().group));
        if (print != null && print.equals(cfg.fingerprints.get(source)) && sameGroup) {
          // Nothing in this source changed since the last good run: keep what it contributed without listing it.
          existing.keySet().stream().filter(k -> k.startsWith(source + ":")).forEach(keep::add);
          prints.put(source, print);
          skipped++;
          continue;
        }
        boolean sourceClean = true;
        for (Item item : fetcher.list(token, source)) {
          String key = source + ":" + item.id();
          keep.add(key);
          Existing known = existing.get(key);
          if (known != null && known.trashed) continue; // the administrator trashed it; do not bring it back
          if (known != null && item.version().equals(known.version) && group.equals(known.group)) {
            unchanged++;
            continue;
          }
          String text;
          try {
            text = item.text().get();
          } catch (ProviderError e) {
            if (e.code().equals("unauthorized") || e.code().equals("rate-limited")) throw e;
            // One unreadable item does not stop its source; its earlier copy stays until it can be read again.
            failures.add(new Failure(source, item.id(), e.code()));
            sourceClean = false;
            continue;
          }
          if (text == null || text.isBlank()) continue;
          String title = title(item.title());
          if (known == null) {
            UUID id = ingestion.submitNote(group, title, item.description(), false, text, cfg.syncUser, null);
            jdbc.sql("UPDATE documents SET external_provider = :p, external_key = :k, external_sha = :s WHERE id = :id")
                .param("p", provider).param("k", key).param("s", item.version()).param("id", id).update();
            created++;
          } else {
            ingestion.revise(known.id, title, item.description(), false, text, null, group);
            jdbc.sql("UPDATE documents SET external_sha = :s WHERE id = :id").param("s", item.version()).param("id", known.id).update();
            updated++;
          }
        }
        // A source is remembered as unchanged only when every item in it was stored.
        if (print != null && sourceClean) prints.put(source, print);
      } catch (ProviderError e) {
        if (e.code().equals("unauthorized") || e.code().equals("rate-limited")) throw new Abort(e.code(), e.retryAfterSeconds());
        failures.add(new Failure(source, null, e.code()));
        // Could not read this source now: keep whatever it already contributed.
        existing.keySet().stream().filter(k -> k.startsWith(source + ":")).forEach(keep::add);
      }
    }
    int removed = 0;
    for (Map.Entry<String, Existing> entry : existing.entrySet()) {
      if (keep.contains(entry.getKey())) continue;
      Existing gone = entry.getValue();
      if (gone.trashed) ingestion.purgeTrashed(gone.id);
      else ingestion.delete(gone.id);
      removed++;
    }
    saveFingerprints(provider, prints);
    return new Result(created, updated, removed, failures.size(), false, unchanged, skipped, List.copyOf(failures));
  }

  /** The source's fingerprint, or null when the provider has none or could not give one (the source is then listed). */
  private static String fingerprint(SourceFetcher fetcher, String token, String source) {
    try {
      return fetcher.fingerprint(token, source);
    } catch (ProviderError e) {
      if (e.code().equals("unauthorized") || e.code().equals("rate-limited")) throw e;
      return null;
    }
  }

  private void saveFingerprints(String provider, Map<String, String> prints) {
    try {
      jdbc.sql("UPDATE integrations SET fingerprints = CAST(:f AS jsonb) WHERE provider = :p")
          .param("f", mapper.writeValueAsString(prints)).param("p", provider).update();
    } catch (tools.jackson.core.JacksonException e) {
      log.warn("Could not store {} fingerprints", provider);
    }
  }

  static String title(String title) {
    return title.length() <= 120 ? title : "…" + title.substring(title.length() - 119);
  }
}
