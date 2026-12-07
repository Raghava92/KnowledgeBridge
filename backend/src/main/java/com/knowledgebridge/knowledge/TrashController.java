package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.web.NotFoundException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Wire shape follows frontend/src/domain/trash.ts trashStateSchema. ADMIN only (see SecurityConfig). */
@RestController
@RequestMapping("/api/trash")
public class TrashController {
  public record FileView(String id, String name, long size) {}

  public record Entry(String id, String title, String trashedAt, String purgeAt, boolean hidden, List<FileView> files) {}

  /** A deleted folder in Trash with how much went with it. */
  public record FolderEntry(String id, String name, String path, String trashedAt, String purgeAt, int folders, int items) {}

  public record State(int retentionDays, List<Entry> entries, List<FolderEntry> folders) {}

  public record RetentionInput(@Min(1) @Max(365) int days) {}

  private final KnowledgeRepository repository;
  private final IngestionService ingestion;
  private final AccessService access;
  private final AuditService audit;
  private FolderService folderService;

  @org.springframework.beans.factory.annotation.Autowired
  void setFolderService(FolderService folderService) {
    this.folderService = folderService;
  }

  public TrashController(KnowledgeRepository repository, IngestionService ingestion, AccessService access, AuditService audit) {
    this.repository = repository;
    this.ingestion = ingestion;
    this.access = access;
    this.audit = audit;
  }

  private State state() {
    int days = repository.retentionDays();
    List<Row> trashed = repository.listTrashed();
    var workspaceFiles = repository.attachmentsFor(trashed.stream().filter(Row::workspace).map(Row::id).toList());
    List<Entry> entries = trashed.stream().map(row -> new Entry(row.id().toString(), row.title(),
        row.trashedAt().toString(), row.trashedAt().plus(Duration.ofDays(days)).toString(), row.locked(),
        files(row, workspaceFiles.getOrDefault(row.id(), List.of())))).toList();
    List<FolderEntry> folders = folderService.trashed().stream().map(f -> new FolderEntry(f.id().toString(), f.name(), f.path(),
        f.trashedAt().toString(), f.trashedAt().plus(Duration.ofDays(days)).toString(), f.folders(), f.items())).toList();
    return new State(days, entries, folders);
  }

  private static List<FileView> files(Row row, List<KnowledgeRepository.Attachment> attachments) {
    if (row.workspace()) {
      return attachments.stream().map(a -> new FileView(a.id().toString(), a.name(), a.size())).toList();
    }
    return row.isNote() ? List.of() : List.of(new FileView(row.id().toString(), row.fileName(), row.fileSize() == null ? 0 : row.fileSize()));
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  private static UUID parse(String id) {
    try {
      return UUID.fromString(id);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
  }

  @GetMapping
  State list() {
    admin();
    return state();
  }

  @PostMapping("/{id}")
  ResponseEntity<Void> move(@PathVariable String id) {
    admin();
    ingestion.trash(repository.find(parse(id)).orElseThrow(NotFoundException::new).id());
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/{id}/restore")
  ResponseEntity<Void> restore(@PathVariable String id) {
    admin();
    Row row = repository.findTrashed(parse(id)).orElseThrow(NotFoundException::new);
    folderService.detachFromTrashedFolder(row.id());
    ingestion.restore(row.id());
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@PathVariable String id) {
    KbPrincipal actor = admin();
    ingestion.purgeTrashed(repository.findTrashed(parse(id)).orElseThrow(NotFoundException::new).id());
    audit.record(actor.id(), "knowledge.purge", id, null);
    return ResponseEntity.noContent().build();
  }

  /** Permanently removes one file from an item in Trash; the item itself stays until it is restored or deleted. */
  @DeleteMapping("/{id}/files/{fileId}")
  ResponseEntity<Void> deleteFile(@PathVariable String id, @PathVariable String fileId) {
    KbPrincipal actor = admin();
    Row row = repository.findTrashed(parse(id)).orElseThrow(NotFoundException::new);
    if (!repository.removeTrashedFile(row, fileId)) throw new NotFoundException();
    audit.record(actor.id(), "knowledge.purge-file", id, fileId);
    return ResponseEntity.noContent().build();
  }

  /** Empty Trash: requires the literal confirmation the UI collects. */
  @DeleteMapping
  ResponseEntity<Void> empty(@RequestParam String confirm) {
    KbPrincipal actor = admin();
    if (!"DELETE".equals(confirm)) throw new IllegalArgumentException("confirmation");
    var rows = repository.listTrashed();
    rows.forEach(row -> ingestion.purgeTrashed(row.id()));
    folderService.trashed().forEach(folder -> folderService.purge(folder.id()));
    audit.record(actor.id(), "knowledge.empty-trash", null, rows.size() + " item(s)");
    return ResponseEntity.noContent().build();
  }

  private UUID trashedFolder(String id) {
    UUID root = parse(id);
    if (folderService.trashed().stream().noneMatch(folder -> folder.id().equals(root))) throw new NotFoundException();
    return root;
  }

  /** Restores a deleted folder with its subfolders and the items deleted with it. */
  @PostMapping("/folders/{id}/restore")
  ResponseEntity<Void> restoreFolder(@PathVariable String id) {
    KbPrincipal actor = admin();
    List<UUID> items = folderService.restore(trashedFolder(id));
    for (UUID item : items) ingestion.restore(item);
    audit.record(actor.id(), "knowledge.folder.restore", id, items.size() + " item(s)");
    return ResponseEntity.noContent().build();
  }

  /** Deletes a trashed folder and the items that went to Trash with it, for good. */
  @DeleteMapping("/folders/{id}")
  ResponseEntity<Void> deleteFolder(@PathVariable String id) {
    KbPrincipal actor = admin();
    UUID root = trashedFolder(id);
    List<UUID> items = folderService.trashedWith(root);
    for (UUID item : items) ingestion.purgeTrashed(item);
    folderService.purge(root);
    audit.record(actor.id(), "knowledge.folder.purge", id, items.size() + " item(s)");
    return ResponseEntity.noContent().build();
  }

  @PutMapping("/retention")
  State retention(@Valid @RequestBody RetentionInput input) {
    admin();
    repository.setRetentionDays(input.days());
    return state();
  }
}
