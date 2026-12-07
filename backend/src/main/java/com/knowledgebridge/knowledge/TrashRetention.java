package com.knowledgebridge.knowledge;

import com.knowledgebridge.ingest.IngestionService;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Permanently deletes documents that have been in Trash longer than the retention setting. */
@Component
public class TrashRetention {
  private static final Logger log = LoggerFactory.getLogger(TrashRetention.class);

  private final KnowledgeRepository repository;
  private final IngestionService ingestion;
  private final FolderService folders;

  public TrashRetention(KnowledgeRepository repository, IngestionService ingestion, FolderService folders) {
    this.repository = repository;
    this.ingestion = ingestion;
    this.folders = folders;
  }

  @Scheduled(initialDelay = 60_000, fixedDelay = 3_600_000)
  public int purgeExpired() {
    int purged = 0;
    for (UUID id : repository.expiredTrash(repository.retentionDays())) {
      ingestion.purgeTrashed(id);
      purged++;
    }
    // Folder trees expire on the same clock as the items that went with them.
    for (UUID root : folders.expired(repository.retentionDays())) {
      for (UUID item : folders.trashedWith(root)) ingestion.purgeTrashed(item);
      folders.purge(root);
      purged++;
    }
    if (purged > 0) log.info("Purged {} expired trash item(s)", purged);
    return purged;
  }
}
