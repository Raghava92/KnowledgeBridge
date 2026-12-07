package com.knowledgebridge.ingest;

import com.knowledgebridge.web.AppSettings;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.SearchIndex;
import com.knowledgebridge.knowledge.EntityTag;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.WorkspaceText;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

/** Parses, stores canonical Markdown and indexes it. Runs on the single ingest thread. */
@Component
public class IngestionWorker {
  private static final Logger log = LoggerFactory.getLogger(IngestionWorker.class);

  private final KnowledgeRepository repository;
  private final SearchIndex index;
  private final com.knowledgebridge.knowledge.ContentHashes hashes;
  private final org.springframework.jdbc.core.simple.JdbcClient jdbc;
  private final org.springframework.jdbc.core.JdbcTemplate batch;

  /** Which sections mention tagged people, projects and teams; absent in unit tests. */
  private com.knowledgebridge.query.EntityLinks entityLinks;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setEntityLinks(com.knowledgebridge.query.EntityLinks entityLinks) {
    this.entityLinks = entityLinks;
  }

  /** Knowledge folders: an item's folder path opens each of its index pages; absent in unit tests. */
  private com.knowledgebridge.knowledge.FolderService folders;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setFolders(com.knowledgebridge.knowledge.FolderService folders) {
    this.folders = folders;
  }

  /** Chapter and item summary pages for long items; absent where no summaries are wanted. */
  private ChapterSummaries summaries;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setSummaries(ChapterSummaries summaries) {
    this.summaries = summaries;
  }

  /** The single ingest queue, so summary pages are written by the same one writer as every other page. */
  private java.util.concurrent.Executor ingestQueue;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setIngestQueue(@org.springframework.beans.factory.annotation.Qualifier("ingestExecutor") java.util.concurrent.Executor queue) {
    this.ingestQueue = queue;
  }

  /**
   * Chapter summaries are model calls that take seconds each. They run here, off the ingest queue, so an item is
   * searchable as soon as its own pages are written and the next upload is not kept waiting.
   */
  private static final java.util.concurrent.ExecutorService SUMMARY_WORK = java.util.concurrent.Executors.newFixedThreadPool(2, task -> {
    Thread thread = new Thread(task, "summaries");
    thread.setDaemon(true);
    return thread;
  });

  /** App setting {@code retrieval_sections}: on (the default) indexes section pages; off indexes one page per item. */
  static final String SECTIONS_SETTING = "retrieval_sections";

  private int indexedSections(UUID id) {
    return jdbc.sql("SELECT index_sections FROM documents WHERE id = :i").param("i", id).query(Integer.class).optional().orElse(1);
  }

  /** Keeps the indexed pages for neighbour lookups and the exact page count for clean-up, in one transaction-free batch. */
  private void storeSections(UUID id, List<Sections.Section> sections, List<String> pages) {
    jdbc.sql("DELETE FROM document_sections WHERE document_id = :i").param("i", id).update();
    List<Object[]> rows = new java.util.ArrayList<>(sections.size());
    for (int n = 0; n < sections.size(); n++) {
      rows.add(new Object[] {id, n, sections.get(n).path(), sections.get(n).locator(), pages.get(n)});
    }
    for (int from = 0; from < rows.size(); from += 500) {
      batch.batchUpdate("INSERT INTO document_sections(document_id, ord, path, locator, page) VALUES (?, ?, ?, ?, ?)",
          rows.subList(from, Math.min(rows.size(), from + 500)));
    }
    jdbc.sql("UPDATE documents SET index_sections = :n WHERE id = :i").param("n", Math.max(1, sections.size())).param("i", id).update();
  }

  /**
   * Adds summary pages after an item's section pages, numbered on from them. Skipped when the item was edited,
   * trashed or failed meanwhile: its next indexing makes new summaries. A GBrain failure leaves the item searchable
   * without summaries.
   */
  void writeSummaries(UUID id, int revision, String group, String title, List<Sections.Section> extra) {
    var now = repository.find(id).orElse(null);
    if (now == null || now.revision() != revision || !"completed".equals(now.status())) return;
    int base = indexedSections(id);
    UUID requestId = UUID.nameUUIDFromBytes((id + "-r" + revision + "-summaries").getBytes(StandardCharsets.UTF_8));
    List<Object[]> rows = new java.util.ArrayList<>(extra.size());
    try {
      for (int k = 0; k < extra.size(); k++) {
        String page = "# " + extra.get(k).page(title);
        index.putPage(group, GbrainIndex.sectionId(id.toString(), base + k), page,
            UUID.nameUUIDFromBytes((requestId + "-s" + k).getBytes(StandardCharsets.UTF_8)));
        rows.add(new Object[] {id, base + k, extra.get(k).path(), extra.get(k).locator(), page});
      }
    } catch (GbrainException e) {
      log.warn("Summary pages for {} not written: {}", id, e.code());
    }
    if (rows.isEmpty()) return;
    batch.batchUpdate("INSERT INTO document_sections(document_id, ord, path, locator, page) VALUES (?, ?, ?, ?, ?)", rows);
    jdbc.sql("UPDATE documents SET index_sections = :n WHERE id = :i").param("n", base + rows.size()).param("i", id).update();
  }

  /**
   * Removes an item's index pages after it left search (Trash or delete), on the ingest queue so it never waits on a
   * person's request and never races a write. The rows are already hidden, so search cannot return the pages meanwhile;
   * a failure leaves pages nobody can retrieve, and a later re-index or delete removes them.
   */
  @Async("ingestExecutor")
  public void removePages(String group, UUID id, int count, UUID requestId) {
    try {
      index.deletePage(group, id.toString(), count, requestId);
    } catch (GbrainException e) {
      log.warn("Index pages of {} not removed yet: {}", id, e.code());
    }
  }

  /** How many index pages an item has (1 when unknown). */
  public int pageCount(UUID id) {
    return indexedSections(id);
  }

  boolean sectionPages() {
    return AppSettings.flag(jdbc, SECTIONS_SETTING, true);
  }

  private org.springframework.context.ApplicationEventPublisher events;

  /** Where finished and failed indexing is announced (outgoing webhooks); absent in unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setEvents(org.springframework.context.ApplicationEventPublisher events) {
    this.events = events;
  }

  private void announce(String type, java.util.Map<String, Object> data) {
    if (events != null) events.publishEvent(com.knowledgebridge.webhooks.KbEvent.now(type, data));
  }

  private void failed(KnowledgeRepository.Row row, String code) {
    repository.setStatus(row.id(), "failed", code);
    announce(com.knowledgebridge.webhooks.KbEvent.DOCUMENT_FAILED,
        java.util.Map.of("id", row.id().toString(), "group", row.groupId(), "code", code));
  }

  public IngestionWorker(KnowledgeRepository repository, SearchIndex index, com.knowledgebridge.knowledge.ContentHashes hashes,
      org.springframework.jdbc.core.simple.JdbcClient jdbc, org.springframework.jdbc.core.JdbcTemplate batch) {
    this.jdbc = jdbc;
    this.batch = batch;
    this.repository = repository;
    this.index = index;
    this.hashes = hashes;
  }

  /**
   * Parses every file that has no text yet and joins notes and files. One unreadable file does not block the others;
   * the item fails only when nothing at all could be read.
   */
  private String parseWorkspace(KnowledgeRepository.Row row) {
    for (var file : repository.attachments(row.id())) {
      if (!file.markdown().isBlank() || file.errorCode() != null) continue;
      try {
        byte[] data = repository.attachmentBytes(row.id(), file.id()).orElseThrow(() -> new ParseException("corrupt_file"));
        repository.setAttachmentResult(file.id(), ParserRegistry.parse(file.type(), data), null);
      } catch (ParseException e) {
        repository.setAttachmentResult(file.id(), "", e.code());
      }
    }
    var files = repository.attachments(row.id());
    String combined = WorkspaceText.combine(row.notes(), files);
    if (combined.isBlank()) {
      throw new ParseException(files.stream().map(f -> f.errorCode()).filter(java.util.Objects::nonNull).findFirst().orElse("empty_file"));
    }
    return combined;
  }

  @Async("ingestExecutor")
  public void process(UUID id) {
    var row = repository.find(id).orElse(null);
    if (row == null) return;
    repository.setStatus(id, "processing", null);
    try {
      String markdown = row.markdown();
      if (row.workspace()) {
        markdown = parseWorkspace(row);
        repository.setMarkdown(id, markdown);
      } else if (com.knowledgebridge.media.MediaTypes.isMediaType(row.type())) {
        if (markdown == null || markdown.isBlank()) throw new ParseException("not_transcribed");
      } else if (!row.isNote()) {
        byte[] data = repository.fileBytes(id).orElseThrow(() -> new ParseException("corrupt_file"));
        markdown = ParserRegistry.parse(row.type(), data);
        repository.setMarkdown(id, markdown);
      }
      hashes.record(id, markdown);
      UUID requestId = UUID.nameUUIDFromBytes((id + "-r" + row.revision()).getBytes(StandardCharsets.UTF_8));
      // The item's own tags, then the tags of the folders it is filed under: a folder's tags describe everything inside.
      List<EntityTag> tags = new java.util.ArrayList<>(EntityTag.parse(row.entitiesJson()));
      if (folders != null) tags.addAll(folders.entitiesForDocument(id));
      String tagsJson = EntityTag.toJson(tags);
      String entities = EntityTag.indexSection(tags);
      int previous = indexedSections(id);
      List<Sections.Section> sections = sectionPages() ? Sections.split(markdown) : List.of();
      if (sections.isEmpty()) sections = List.of(new Sections.Section("", "", markdown));
      // "HR › Policies › Travel policy": the folder a person filed the item under is context search can match on.
      String folderPath = folders == null ? "" : folders.pathForDocument(id);
      String title = folderPath.isEmpty() ? row.title()
          : folderPath + com.knowledgebridge.knowledge.FolderService.SEPARATOR + row.title();
      List<String> pages = new java.util.ArrayList<>(sections.size());
      for (int n = 0; n < sections.size(); n++) {
        // One index page per section, each opening with its context line; section 0 keeps the item's own page id.
        String head = sections.size() == 1 && sections.get(0).path().isEmpty() && sections.get(0).locator().isEmpty()
            ? title + "\n\n" + sections.get(0).text() : sections.get(n).page(title);
        String page = "# " + head + (n == 0 ? entities : "");
        UUID each = n == 0 ? requestId : UUID.nameUUIDFromBytes((requestId + "-s" + n).getBytes(StandardCharsets.UTF_8));
        index.putPage(row.groupId(), GbrainIndex.sectionId(id.toString(), n), page, each);
        pages.add(page);
      }
      // Pages the previous revision had beyond the new count are removed exactly, then one probe catches older leftovers.
      index.deleteSections(row.groupId(), id.toString(), sections.size(), previous, requestId);
      storeSections(id, sections, pages);
      if (entityLinks != null) entityLinks.record(id, tagsJson, sections);
      if (repository.find(id).isEmpty()) {
        index.deletePage(row.groupId(), id.toString(), UUID.nameUUIDFromBytes((id + "-trashed").getBytes(StandardCharsets.UTF_8)));
        return;
      }
      repository.setStatus(id, "completed", null);
      announce(com.knowledgebridge.webhooks.KbEvent.DOCUMENT_INDEXED,
          java.util.Map.of("id", id.toString(), "group", row.groupId(), "title", row.title()));
      if (summaries != null && sections.size() >= ChapterSummaries.MIN_SECTIONS) {
        // Summary pages follow the passages, so overview questions find the right chapter first.
        List<Sections.Section> written = List.copyOf(sections);
        int revision = row.revision();
        String group = row.groupId();
        SUMMARY_WORK.execute(() -> {
          List<Sections.Section> extra = summaries.summarize(id, row.title(), written);
          if (extra.isEmpty()) return;
          Runnable write = () -> writeSummaries(id, revision, group, title, extra);
          if (ingestQueue != null) ingestQueue.execute(write);
          else write.run();
        });
      }
    } catch (ParseException e) {
      failed(row, e.code());
    } catch (GbrainException e) {
      log.warn("Indexing {} failed: {}", id, e.code());
      failed(row, e.unavailable() ? "index_unavailable" : "index_rejected");
    } catch (RuntimeException e) {
      log.error("Ingestion of {} failed", id, e);
      failed(row, "internal_error");
    }
  }
}
