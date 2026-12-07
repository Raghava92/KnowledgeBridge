package com.knowledgebridge.ops;

import com.knowledgebridge.ingest.IngestionWorker;
import com.knowledgebridge.knowledge.DuplicateService;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Component;

/**
 * Scheduled library upkeep, off until the operator sets a cron expression (Spring's six fields, server time zone):
 *
 * <ul>
 *   <li>{@code KB_REINDEX_CRON}: re-indexes every active document in GBrain, as People and access &gt; System &gt; Re-index
 *       does. Skipped while documents are still being indexed.
 *   <li>{@code KB_DUPLICATES_CRON}: with {@code KB_DUPLICATES_MODE=trash-exact}, keeps the oldest of every group of exact
 *       copies and moves the rest to Trash (restorable); with {@code report} (the default) only counts them.
 * </ul>
 *
 * <p>Each job takes a lease in {@link JobLock}, so it runs once per schedule however many servers share the database. An
 * empty value or "-" switches a job off; an invalid expression stops startup with a message naming the setting.
 */
@Component
public class MaintenanceSchedule implements SchedulingConfigurer {
  private static final Logger log = LoggerFactory.getLogger(MaintenanceSchedule.class);
  static final String REINDEX = "reindex";
  static final String DUPLICATES = "duplicates";
  private static final Duration LEASE = Duration.ofMinutes(30);

  private final KnowledgeRepository documents;
  private final IngestionWorker worker;
  private final DuplicateService duplicates;
  private final JobLock lock;
  private final String reindexCron;
  private final String duplicatesCron;
  private final String duplicatesMode;

  public MaintenanceSchedule(KnowledgeRepository documents, IngestionWorker worker, DuplicateService duplicates, JobLock lock,
      @Value("${kb.maintenance.reindex-cron:-}") String reindexCron,
      @Value("${kb.maintenance.duplicates-cron:-}") String duplicatesCron,
      @Value("${kb.maintenance.duplicates-mode:report}") String duplicatesMode) {
    this.documents = documents;
    this.worker = worker;
    this.duplicates = duplicates;
    this.lock = lock;
    this.reindexCron = cron("KB_REINDEX_CRON", reindexCron);
    this.duplicatesCron = cron("KB_DUPLICATES_CRON", duplicatesCron);
    this.duplicatesMode = "trash-exact".equals(duplicatesMode) ? duplicatesMode : "report";
  }

  /** "-" for off, else a valid cron expression. */
  static String cron(String setting, String value) {
    String trimmed = value == null ? "" : value.trim();
    if (trimmed.isEmpty() || "-".equals(trimmed)) return "-";
    if (!CronExpression.isValidExpression(trimmed)) {
      throw new IllegalStateException(setting + " is not a valid six-field cron expression (for example 0 0 3 * * SUN)");
    }
    return trimmed;
  }

  @Override
  public void configureTasks(ScheduledTaskRegistrar registrar) {
    if (!"-".equals(reindexCron)) registrar.addCronTask(this::scheduledReindex, reindexCron);
    if (!"-".equals(duplicatesCron)) registrar.addCronTask(this::scheduledDuplicates, duplicatesCron);
  }

  /** Queues every active document for re-indexing, unless indexing is already in progress. */
  public void scheduledReindex() {
    lock.runExclusive(REINDEX, LEASE, this::reindex).ifPresent(result -> log.info("Scheduled re-index: {}", result));
  }

  /** Counts exact copies, or keeps the oldest of each and moves the rest to Trash in trash-exact mode. */
  public void scheduledDuplicates() {
    lock.runExclusive(DUPLICATES, LEASE, this::cleanDuplicates).ifPresent(result -> log.info("Scheduled duplicates: {}", result));
  }

  String reindex() {
    Map<String, Long> now = documents.statusCounts();
    if (now.getOrDefault("pending", 0L) + now.getOrDefault("processing", 0L) > 0) return "skipped: indexing in progress";
    List<UUID> ids = documents.requeueAll();
    ids.forEach(worker::process);
    return "queued " + ids.size() + " document(s)";
  }

  String cleanDuplicates() {
    if ("trash-exact".equals(duplicatesMode)) return "moved " + duplicates.keepOldestOfEachCopyGroup() + " copy(ies) to Trash";
    return "found " + duplicates.clusters().size() + " group(s) of exact copies (report only)";
  }

  /** The schedule as configured and the last run of each job, for the operations page. */
  public Map<String, Object> status() {
    return Map.of("reindexCron", reindexCron, "duplicatesCron", duplicatesCron, "duplicatesMode", duplicatesMode,
        "runs", lock.runs());
  }
}
