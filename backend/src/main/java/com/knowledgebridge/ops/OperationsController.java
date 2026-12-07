package com.knowledgebridge.ops;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainClient;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GroupProvisioner;
import com.knowledgebridge.ingest.IngestionWorker;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.query.AnswerDiagnostics;
import com.knowledgebridge.secret.SecretCipher;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Operator tools (ADMIN only). PostgreSQL is the source of truth; GBrain is an index that can be rebuilt from it, so a
 * lost or corrupted index is repaired with {@code POST /api/admin/reindex}. Health reports reachability only and never
 * returns credentials.
 */
@RestController
@RequestMapping("/api/admin")
public class OperationsController {
  private final AccessService access;
  private final KnowledgeRepository documents;
  private final IngestionWorker worker;
  private final AuditService audit;
  private final GbrainClient gbrain;
  private final JdbcClient jdbc;
  private final ModelService models;
  private final SecretCipher cipher;
  private final GroupProvisioner provisioner;
  private final AnswerDiagnostics diagnostics;
  private final LlmRouter router;
  private final org.springframework.core.env.Environment environment;
  private com.knowledgebridge.knowledge.DuplicateService duplicates;

  /** Counted in System health; absent in tests that build the controller without it. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setDuplicates(com.knowledgebridge.knowledge.DuplicateService duplicates) {
    this.duplicates = duplicates;
  }

  private DiskEncryption diskEncryption;

  /** Shown in System health; absent in tests that build the controller without it. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setDiskEncryption(DiskEncryption diskEncryption) {
    this.diskEncryption = diskEncryption;
  }

  public OperationsController(AccessService access, KnowledgeRepository documents, IngestionWorker worker, AuditService audit,
      GbrainClient gbrain, JdbcClient jdbc, ModelService models, SecretCipher cipher, GroupProvisioner provisioner,
      AnswerDiagnostics diagnostics, LlmRouter router, org.springframework.core.env.Environment environment) {
    this.access = access;
    this.documents = documents;
    this.worker = worker;
    this.audit = audit;
    this.gbrain = gbrain;
    this.jdbc = jdbc;
    this.models = models;
    this.cipher = cipher;
    this.provisioner = provisioner;
    this.diagnostics = diagnostics;
    this.router = router;
    this.environment = environment;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  /** Re-indexes every active document in its group's source. One at a time, in the background. */
  @PostMapping("/reindex")
  ResponseEntity<Map<String, Object>> reindex() {
    KbPrincipal actor = admin();
    Map<String, Long> now = documents.statusCounts();
    if (now.getOrDefault("pending", 0L) + now.getOrDefault("processing", 0L) > 0) throw new Rejected("busy");
    List<UUID> ids = documents.requeueAll();
    ids.forEach(worker::process);
    audit.record(actor.id(), "ops.reindex", null, ids.size() + " document(s)");
    return ResponseEntity.status(HttpStatus.ACCEPTED).body(Map.of("queued", ids.size()));
  }

  @GetMapping("/reindex")
  Map<String, Object> progress() {
    admin();
    Map<String, Long> counts = documents.statusCounts();
    Map<String, Object> out = new LinkedHashMap<>();
    long total = counts.values().stream().mapToLong(Long::longValue).sum();
    out.put("total", total);
    for (String status : new String[] {"completed", "pending", "processing", "failed"}) out.put(status, counts.getOrDefault(status, 0L));
    out.put("running", counts.getOrDefault("pending", 0L) + counts.getOrDefault("processing", 0L) > 0);
    return out;
  }

  @GetMapping("/health")
  Map<String, Object> health() {
    admin();
    Map<String, Object> out = new LinkedHashMap<>();
    boolean database;
    try {
      database = jdbc.sql("SELECT 1").query(Integer.class).single() == 1;
    } catch (RuntimeException e) {
      database = false;
    }
    out.put("database", database);
    long started = System.nanoTime();
    try {
      jdbc.sql("SELECT 1").query(Integer.class).single();
    } catch (RuntimeException e) {
      // already reported through "database"
    }
    out.put("databaseMillis", (System.nanoTime() - started) / 1_000_000);
    Map<String, String> names = new LinkedHashMap<>();
    try {
      jdbc.sql("SELECT id, name FROM access_groups WHERE deleted_at IS NULL").query((rs, i) -> names.put(rs.getString(1), rs.getString(2))).list();
    } catch (RuntimeException e) {
      // names are a convenience; the id is shown instead
    }
    List<Map<String, Object>> groups = new ArrayList<>();
    for (String group : access.allGroups()) {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("group", group);
      row.put("name", names.getOrDefault(group, group));
      long begun = System.nanoTime();
      try {
        gbrain.call(group, "whoami", Map.of());
        row.put("ok", true);
      } catch (GbrainException e) {
        row.put("ok", false);
        row.put("code", e.code());
      }
      row.put("millis", (System.nanoTime() - begun) / 1_000_000);
      groups.add(row);
    }
    out.put("search", groups);
    var catalog = models.catalog(true);
    out.put("answerModels", catalog.size());
    out.put("defaultModel", catalog.stream().filter(m -> Boolean.TRUE.equals(m.isDefault())).map(m -> m.name()).findFirst().orElse(null));
    out.put("secretStorage", cipher.available());
    out.put("groupProvisioning", provisioner.available());
    out.put("documents", documents.statusCounts());
    out.put("duplicatesWaiting", duplicates == null ? 0 : duplicates.waiting());
    List<Map<String, Object>> failed = new ArrayList<>();
    try {
      jdbc.sql("SELECT id, title, error_code, group_id FROM documents WHERE deleted_at IS NULL AND status = 'failed' ORDER BY updated_at DESC LIMIT 20")
          .query((rs, i) -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", rs.getString(1));
            row.put("title", rs.getString(2));
            row.put("error", rs.getString(3));
            row.put("group", rs.getString(4));
            failed.add(row);
            return null;
          }).list();
    } catch (RuntimeException e) {
      // the list is a convenience for troubleshooting
    }
    out.put("failedDocuments", failed);
    out.put("answers", diagnostics.snapshot());
    Runtime runtime = Runtime.getRuntime();
    out.put("uptimeSeconds", java.lang.management.ManagementFactory.getRuntimeMXBean().getUptime() / 1000);
    out.put("memoryUsedMb", (runtime.totalMemory() - runtime.freeMemory()) / 1_048_576);
    out.put("memoryMaxMb", runtime.maxMemory() / 1_048_576);
    out.put("javaVersion", System.getProperty("java.version"));
    out.put("threads", java.lang.management.ManagementFactory.getThreadMXBean().getThreadCount());
    out.put("processors", runtime.availableProcessors());
    try {
      double cpu = ((com.sun.management.OperatingSystemMXBean) java.lang.management.ManagementFactory.getOperatingSystemMXBean()).getProcessCpuLoad();
      if (cpu >= 0) out.put("cpuPercent", Math.round(cpu * 100));
    } catch (RuntimeException | LinkageError e) {
      // not every runtime reports CPU load
    }
    try {
      out.put("requests24h", jdbc.sql("SELECT count(*) FROM usage_events WHERE created_at > now() - interval '24 hours'").query(Long.class).single());
      out.put("problems24h", jdbc.sql("SELECT count(*) FROM usage_events WHERE created_at > now() - interval '24 hours' AND outcome = 'unavailable'").query(Long.class).single());
      var average = jdbc.sql("SELECT avg(latency_ms) FROM usage_events WHERE created_at > now() - interval '24 hours' AND kind = 'synthesis' AND latency_ms IS NOT NULL AND coalesce(outcome, '') <> 'cache-hit'").query(Double.class).optional();
      average.ifPresent(value -> out.put("averageAnswerMillis24h", Math.round(value)));
      out.put("lockedAccounts", jdbc.sql("SELECT count(*) FROM login_attempts WHERE locked_until > now()").query(Long.class).single());
      out.put("failedSignIns24h", jdbc.sql("SELECT coalesce(sum(failures), 0) FROM login_attempts WHERE last_failure > now() - interval '24 hours'").query(Long.class).single());
    } catch (RuntimeException e) {
      // the activity and security counts are a convenience for troubleshooting
    }
    out.put("profile", String.join(",", environment.getActiveProfiles()).isBlank() ? "default" : String.join(",", environment.getActiveProfiles()));
    String version = OperationsController.class.getPackage().getImplementationVersion();
    out.put("version", version == null ? "development build" : version);
    java.io.File disk = new java.io.File(".");
    out.put("diskFreeGb", disk.getUsableSpace() / 1_073_741_824L);
    out.put("diskTotalGb", disk.getTotalSpace() / 1_073_741_824L);
    if (diskEncryption != null) out.put("diskEncryption", diskEncryption.status());
    out.put("checkedAt", Instant.now().toString());
    return out;
  }

  /** One tiny call to the default answer model, so a broken key, quota or route shows up here instead of in someone's question. */
  @PostMapping("/health/model")
  Map<String, Object> testModel() {
    admin();
    Map<String, Object> out = new LinkedHashMap<>();
    long begun = System.nanoTime();
    try {
      ModelService.Selected selected = models.resolve(null, true);
      out.put("model", selected.name());
      router.complete(selected.target(), "Reply with the JSON object {\"ok\": true}.", "ping",
          Map.of("type", "object", "additionalProperties", false, "required", List.of("ok"),
              "properties", Map.of("ok", Map.of("type", "boolean"))));
      out.put("ok", true);
    } catch (RuntimeException e) {
      out.put("ok", false);
      out.put("error", e.getCause() != null && e.getCause().getMessage() != null ? e.getCause().getMessage() : String.valueOf(e.getMessage()));
    }
    out.put("millis", (System.nanoTime() - begun) / 1_000_000);
    return out;
  }
}
