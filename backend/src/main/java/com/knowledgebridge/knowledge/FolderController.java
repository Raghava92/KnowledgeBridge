package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.web.NotFoundException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Folders in the Knowledge section. Everyone signed in sees the folders that hold items they may read; only admins
 * create, rename, move or delete folders and move items between them. Changing where an item sits re-indexes it,
 * because its folder path is part of what search reads.
 */
@RestController
@RequestMapping("/api/knowledge/folders")
public class FolderController {
  /** A folder as shown: {@code items} counts the readable items directly inside it. */
  public record FolderView(String id, String parentId, String name, String description, String path, int items,
      List<EntityTag> entities) {}

  /** Create or change a folder; {@code entities} left out on a change keeps the folder's tags. */
  public record FolderInput(@NotBlank @Size(max = 120) String name, String parentId, @Size(max = 500) String description,
      List<EntityTag> entities) {}

  /** Folder upload: the folder path inside the chosen folder, slash separated ("Specs/2025"). */
  public record PathInput(@NotBlank @Size(max = 1000) String path, String parentId) {}

  /** Move items into a folder; a null folder moves them to the top level. */
  public record MoveInput(@NotNull @Size(min = 1, max = 500) List<String> ids, String folderId) {}

  private final FolderService folders;
  private final KnowledgeRepository repository;
  private final AccessService access;
  private final IngestionService ingestion;
  private final AuditService audit;

  public FolderController(FolderService folders, KnowledgeRepository repository, AccessService access,
      IngestionService ingestion, AuditService audit) {
    this.folders = folders;
    this.repository = repository;
    this.access = access;
    this.ingestion = ingestion;
    this.audit = audit;
  }

  @GetMapping
  List<FolderView> list() {
    KbPrincipal user = CurrentUser.require();
    List<FolderService.Folder> all = folders.all();
    Map<UUID, FolderService.Folder> byId = FolderService.byId(all);
    List<UUID> readable = repository.list(access.permittedSources(user)).stream()
        .filter(row -> user.isAdmin() || !row.locked()).map(KnowledgeRepository.Row::id).toList();
    Map<UUID, Integer> counts = new HashMap<>();
    for (UUID folder : folders.folderOf(readable).values()) counts.merge(folder, 1, Integer::sum);
    // A person who is not an admin sees a folder only when it or a folder below it holds something they may read.
    Set<UUID> visible = new HashSet<>();
    if (user.isAdmin()) {
      visible.addAll(byId.keySet());
    } else {
      for (UUID folder : counts.keySet()) {
        Set<UUID> seen = new HashSet<>();
        for (UUID at = folder; at != null && seen.add(at) && byId.containsKey(at); at = byId.get(at).parentId()) visible.add(at);
      }
    }
    return all.stream().filter(folder -> visible.contains(folder.id()))
        .map(folder -> view(folder, byId, counts.getOrDefault(folder.id(), 0))).toList();
  }

  private static FolderView view(FolderService.Folder folder, Map<UUID, FolderService.Folder> byId, int items) {
    return new FolderView(folder.id().toString(), folder.parentId() == null ? null : folder.parentId().toString(),
        folder.name(), folder.description(), FolderService.pathOf(folder.id(), byId), items, folder.entities());
  }

  @PostMapping
  ResponseEntity<FolderView> create(@Valid @RequestBody FolderInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    FolderService.Folder created = folders.create(input.name(), id(input.parentId()), input.description(), input.entities(), user.id());
    audit.record(user.id(), "knowledge.folder.create", created.id().toString(), created.name());
    return ResponseEntity.status(HttpStatus.CREATED).body(view(created, FolderService.byId(folders.all()), 0));
  }

  @PostMapping("/path")
  FolderView ensurePath(@Valid @RequestBody PathInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    UUID id = folders.ensurePath(input.path(), id(input.parentId()), user.id());
    var byId = FolderService.byId(folders.all());
    return view(byId.get(id), byId, 0);
  }

  @PutMapping("/{id}")
  FolderView update(@PathVariable String id, @Valid @RequestBody FolderInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    UUID folderId = existing(id);
    reindex(folders.update(folderId, input.name(), id(input.parentId()), input.description(), input.entities()));
    audit.record(user.id(), "knowledge.folder.update", id, input.name());
    var byId = FolderService.byId(folders.all());
    return view(byId.get(folderId), byId, 0);
  }

  /** Moves the folder, its subfolders and everything inside to Trash; Trash restores it all together. */
  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    UUID root = existing(id);
    List<UUID> inside = folders.trash(root);
    for (UUID document : inside) ingestion.trash(document);
    folders.markTrashedWith(inside, root);
    audit.record(user.id(), "knowledge.folder.trash", id, inside.size() + " item(s)");
    return ResponseEntity.noContent().build();
  }

  /** Merge one folder into another: the target to merge into. */
  public record MergeInput(@NotBlank String targetId) {}

  /**
   * Merges the folder into another: everything inside moves to the target (same-named subfolders are merged too), the
   * emptied folder is removed and the moved items are re-indexed with their new path. Returns the target.
   */
  @PostMapping("/{id}/merge")
  FolderView merge(@PathVariable String id, @Valid @RequestBody MergeInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    UUID source = existing(id);
    UUID target = existing(input.targetId());
    String name = folders.find(source).map(FolderService.Folder::name).orElse(id);
    List<UUID> moved = folders.merge(source, target);
    reindex(moved);
    audit.record(user.id(), "knowledge.folder.merge", id, name + " into " + input.targetId() + ", " + moved.size() + " item(s)");
    var byId = FolderService.byId(folders.all());
    return view(byId.get(target), byId, 0);
  }

  @PutMapping("/items")
  Map<String, Integer> move(@Valid @RequestBody MoveInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    List<UUID> ids = input.ids().stream().map(FolderController::id).toList();
    List<UUID> moved = folders.move(ids, id(input.folderId()));
    reindex(moved);
    audit.record(user.id(), "knowledge.folder.move", input.folderId(), moved.size() + " item(s)");
    return Map.of("moved", moved.size());
  }

  private void reindex(List<UUID> documents) {
    for (UUID document : documents) ingestion.retry(document);
  }

  private UUID existing(String raw) {
    UUID id = id(raw);
    if (id == null || folders.find(id).isEmpty()) throw new NotFoundException();
    return id;
  }

  private static UUID id(String raw) {
    if (raw == null || raw.isBlank()) return null;
    try {
      return UUID.fromString(raw);
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("id");
    }
  }
}
