package com.knowledgebridge.ingest;

import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.SearchIndex;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.web.UnavailableException;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class IngestionService {
  public static final long MAX_BYTES = 100L * 1024 * 1024;

  private final KnowledgeRepository repository;
  private final IngestionWorker worker;
  private final SearchIndex index;

  public IngestionService(KnowledgeRepository repository, IngestionWorker worker, SearchIndex index) {
    this.repository = repository;
    this.worker = worker;
    this.index = index;
  }

  public UUID submitNote(String group, String title, String description, boolean downloadAllowed,
      String content, long ownerId, String entitiesJson) {
    return submitNote(group, title, description, downloadAllowed, content, ownerId, entitiesJson, null);
  }

  /** As above, placed in {@code folderId} (null: top level) before indexing, so its first index pages carry the path. */
  public UUID submitNote(String group, String title, String description, boolean downloadAllowed,
      String content, long ownerId, String entitiesJson, UUID folderId) {
    UUID id = repository.insert(group, title, description, "note", null, downloadAllowed, content, ownerId, entitiesJson);
    repository.setFolder(id, folderId);
    worker.process(id);
    return id;
  }

  /** The file is stored first; a type or size problem is rejected before anything is persisted. */
  public UUID submitFile(String group, String title, String description, boolean downloadAllowed,
      String fileName, String mime, byte[] data, long ownerId, String entitiesJson) {
    return submitFile(group, title, description, downloadAllowed, fileName, mime, data, ownerId, entitiesJson, null);
  }

  /** As above, placed in {@code folderId} (null: top level) before indexing. */
  public UUID submitFile(String group, String title, String description, boolean downloadAllowed,
      String fileName, String mime, byte[] data, long ownerId, String entitiesJson, UUID folderId) {
    String type = ParserRegistry.typeFor(fileName);
    if (data.length == 0) throw new ParseException("empty_file");
    if (data.length > MAX_BYTES) throw new ParseException("too_large");
    String effectiveTitle = title == null || title.isBlank() ? stripExtension(fileName) : title;
    UUID id = repository.insert(group, effectiveTitle, description, type, fileName, downloadAllowed, "", ownerId, entitiesJson);
    repository.insertFile(id, mime == null || mime.isBlank() ? "application/octet-stream" : mime, data);
    repository.setFolder(id, folderId);
    worker.process(id);
    return id;
  }

  /**
   * Edits an item and re-indexes it. When {@code newGroup} differs from the current group the page is removed from the
   * old group's source first, so the document is never readable from two groups at once.
   */
  public void revise(UUID id, String title, String description, boolean downloadAllowed, String noteContent,
      String entitiesJson, String newGroup) {
    var row = repository.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    String move = newGroup != null && !newGroup.isBlank() && !newGroup.equals(row.groupId()) ? newGroup : null;
    if (move != null) {
      try {
        index.deletePage(row.groupId(), id.toString(), UUID.nameUUIDFromBytes((id + "-move-r" + row.revision()).getBytes()));
      } catch (GbrainException e) {
        throw new UnavailableException("GBrain delete failed: " + e.code(), e);
      }
    }
    repository.revise(id, title, description, downloadAllowed, noteContent, entitiesJson, move);
    worker.process(id);
  }

  /** Checks one file of a workspace (supported type, not empty, not too large) before anything is stored. */
  public static KnowledgeRepository.Upload checkedUpload(String fileName, String mime, byte[] data) {
    if (fileName == null || fileName.isBlank() || fileName.length() > 255) throw new ParseException("unsupported_type");
    String type = ParserRegistry.typeFor(fileName);
    if (data.length == 0) throw new ParseException("empty_file");
    if (data.length > MAX_BYTES) throw new ParseException("too_large");
    return new KnowledgeRepository.Upload(fileName, mime == null || mime.isBlank() ? "application/octet-stream" : mime, type, data);
  }

  /** Creates a workspace: notes plus any number of files, indexed together as one page. */
  public UUID submitWorkspace(String group, String title, String description, boolean downloadAllowed, String notes,
      List<KnowledgeRepository.Upload> uploads, long ownerId, String entitiesJson) {
    return submitWorkspace(group, title, description, downloadAllowed, notes, uploads, ownerId, entitiesJson, null);
  }

  /** As above, placed in {@code folderId} (null: top level) before indexing. */
  public UUID submitWorkspace(String group, String title, String description, boolean downloadAllowed, String notes,
      List<KnowledgeRepository.Upload> uploads, long ownerId, String entitiesJson, UUID folderId) {
    String effectiveTitle = title == null || title.isBlank()
        ? (uploads.isEmpty() ? null : stripExtension(uploads.get(0).name())) : title.strip();
    if (effectiveTitle == null) throw new IllegalArgumentException("title");
    UUID id = repository.createWorkspace(group, effectiveTitle, description, downloadAllowed, notes == null ? "" : notes,
        uploads, ownerId, entitiesJson);
    repository.setFolder(id, folderId);
    worker.process(id);
    return id;
  }

  /** Edits a workspace (or converts a note or single-file item into one) and re-indexes it. */
  public void saveWorkspace(UUID id, String title, String description, boolean downloadAllowed, String notes,
      String entitiesJson, String newGroup, List<KnowledgeRepository.Upload> uploads, Collection<UUID> removeIds,
      boolean removeOriginal) {
    var row = repository.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    String move = newGroup != null && !newGroup.isBlank() && !newGroup.equals(row.groupId()) ? newGroup : null;
    if (move != null) {
      try {
        index.deletePage(row.groupId(), id.toString(), UUID.nameUUIDFromBytes((id + "-move-r" + row.revision()).getBytes()));
      } catch (GbrainException e) {
        throw new UnavailableException("GBrain delete failed: " + e.code(), e);
      }
    }
    repository.applyWorkspace(id, title, description, downloadAllowed, notes == null ? "" : notes, entitiesJson, move,
        uploads, removeIds, removeOriginal);
    worker.process(id);
  }

  /** Replaces the stored file of a single-file item and re-indexes it. */
  public void replaceFile(UUID id, String title, String description, boolean downloadAllowed, KnowledgeRepository.Upload upload) {
    repository.replaceFile(id, upload.type(), upload.name(), upload.mime(), upload.content(), title, description, downloadAllowed);
    worker.process(id);
  }

  public void retry(UUID id) {
    repository.clearAttachmentErrors(id);
    repository.requeue(id);
    worker.process(id);
  }

  /** GBrain first, so a failed removal leaves the row visible and retryable instead of orphaning the page. */
  /**
   * Deletes an item for good. The row goes first, so it is out of search at once; its index pages are removed in the
   * background (see {@link IngestionWorker#removePages}).
   */
  public void delete(UUID id) {
    var row = repository.find(id).orElse(null);
    if (row == null) return;
    int pages = worker.pageCount(id);
    repository.delete(id);
    worker.removePages(row.groupId(), id, pages, UUID.nameUUIDFromBytes((id + "-delete").getBytes()));
  }

  /**
   * Moves an item to Trash. Hiding the row takes it out of every search path at once (each one reads only rows that are
   * not trashed); the index pages are removed in the background, so the request does not wait on one GBrain call per
   * section.
   */
  public void trash(UUID id) {
    var row = repository.find(id).orElse(null);
    if (row == null) return;
    repository.trash(id);
    worker.removePages(row.groupId(), id, worker.pageCount(id),
        UUID.nameUUIDFromBytes((id + "-trash-r" + row.revision()).getBytes()));
  }

  public void restore(UUID id) {
    repository.untrash(id);
    worker.process(id);
  }

  /** Drops a trashed item's rows for good. */
  public void purgeTrashed(UUID id) {
    var row = repository.findTrashed(id).orElse(null);
    if (row == null) return;
    int pages = worker.pageCount(id);
    repository.delete(id);
    // Trash normally removed the pages already; this catches any its background removal could not reach.
    worker.removePages(row.groupId(), id, pages, UUID.nameUUIDFromBytes((id + "-purge").getBytes()));
  }

  private static String stripExtension(String name) {
    int dot = name.lastIndexOf('.');
    return dot > 0 ? name.substring(0, dot) : name;
  }
}
