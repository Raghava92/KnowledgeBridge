package com.knowledgebridge.knowledge;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.web.NotFoundException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
import org.springframework.web.multipart.MultipartFile;

/** Wire shape follows frontend/src/domain/knowledge.ts knowledgeItemSchema. */
@RestController
@RequestMapping("/api/knowledge")
public class KnowledgeController {
  public record NoteInput(@NotBlank @Size(max = 120) String title, @Size(max = 500) String description,
      Boolean downloadAllowed, @NotBlank String content, String group, List<EntityTag> entities, String folderId) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Attachment(String id, String name, long size, String mime, String status, String message) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Item(String id, String title, String content, List<Attachment> attachments, boolean downloadAllowed,
      String fileName, String description, String type, String owner, String createdAt, String status,
      boolean hidden, String accessGroup, List<EntityTag> entities, String workspaceNotes, String folderId) {}

  private final KnowledgeRepository repository;
  private final AccessService access;
  private final IngestionService ingestion;
  private final AuditService audit;
  private final com.knowledgebridge.media.MediaService media;
  private final FolderService folders;

  public KnowledgeController(KnowledgeRepository repository, AccessService access, IngestionService ingestion, AuditService audit,
      com.knowledgebridge.media.MediaService media, FolderService folders) {
    this.media = media;
    this.folders = folders;
    this.repository = repository;
    this.access = access;
    this.ingestion = ingestion;
    this.audit = audit;
  }

  private Item view(Row row) {
    return view(row, row.workspace() ? repository.attachments(row.id()) : List.of(), folders.folderOf(List.of(row.id())).get(row.id()));
  }

  /** A workspace lists its files from the database; a single-file item is its own one attachment. */
  static Item view(Row row, List<KnowledgeRepository.Attachment> files, UUID folderId) {
    List<Attachment> attachments;
    if (row.workspace()) {
      attachments = files.stream().map(file -> new Attachment(file.id().toString(), file.name(), file.size(), file.mime(),
          file.errorCode() != null ? "failed" : "completed".equals(row.status()) ? "ready" : "stored", file.errorCode())).toList();
    } else {
      attachments = row.isNote() ? null : List.of(new Attachment(row.id().toString(),
          row.fileName(), row.fileSize() == null ? 0 : row.fileSize(), row.mime() == null ? "" : row.mime(),
          "failed".equals(row.status()) ? "failed" : "completed".equals(row.status()) ? "ready" : "stored",
          row.errorCode()));
    }
    return new Item(row.id().toString(), row.title(), row.locked() ? "" : row.markdown(), attachments,
        row.downloadAllowed(), row.workspace() ? null : row.fileName(), row.description(), row.type(), row.owner(),
        row.createdAt().toString(), row.status(), row.locked(), row.groupId(),
        row.locked() ? null : tags(row), row.workspace() && !row.locked() ? row.notes() : null,
        folderId == null ? null : folderId.toString());
  }

  private static List<EntityTag> tags(Row row) {
    List<EntityTag> tags = EntityTag.parse(row.entitiesJson());
    return tags.isEmpty() ? null : tags;
  }

  /** Unknown, deleted and unpermitted documents all look the same: 404. */
  private Row readable(String rawId, KbPrincipal user) {
    UUID id;
    try {
      id = UUID.fromString(rawId);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
    Row row = repository.find(id).orElseThrow(NotFoundException::new);
    if (!access.canRead(user, row.groupId()) || (row.locked() && !user.isAdmin())) throw new NotFoundException();
    return row;
  }

  /** The upload's target folder: absent means the top level; an unknown or malformed id is rejected. */
  private UUID folder(String raw) {
    if (raw == null || raw.isBlank()) return null;
    UUID id;
    try {
      id = UUID.fromString(raw);
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("folder");
    }
    if (folders.find(id).isEmpty()) throw new IllegalArgumentException("folder");
    return id;
  }

  private String group(String requested) {
    String group = requested == null || requested.isBlank() ? AccessService.ALL_GROUP : requested;
    if (!access.allGroups().contains(group)) throw new IllegalArgumentException("unknown group");
    return group;
  }

  @GetMapping
  List<Item> list() {
    KbPrincipal user = CurrentUser.require();
    List<Row> rows = repository.list(access.permittedSources(user)).stream()
        .filter(row -> user.isAdmin() || !row.locked()).toList();
    var files = repository.attachmentsFor(rows.stream().filter(Row::workspace).map(Row::id).toList());
    var placed = folders.folderOf(rows.stream().map(Row::id).toList());
    return rows.stream().map(row -> view(row, files.getOrDefault(row.id(), List.of()), placed.get(row.id()))).toList();
  }

  @GetMapping("/{id}")
  Item get(@PathVariable String id) {
    return view(readable(id, CurrentUser.require()));
  }

  @PostMapping
  ResponseEntity<Item> create(@Valid @RequestBody NoteInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    UUID id = ingestion.submitNote(group(input.group()), input.title().strip(), input.description(),
        Boolean.TRUE.equals(input.downloadAllowed()), input.content(), user.id(),
        EntityTag.toJson(EntityTag.sanitize(input.entities())), folder(input.folderId()));
    return ResponseEntity.status(HttpStatus.CREATED).body(view(repository.find(id).orElseThrow()));
  }

  @PostMapping("/workspace")
  ResponseEntity<Item> workspace(@RequestParam(required = false) MultipartFile file,
      @RequestParam(required = false) String title, @RequestParam(required = false) String description,
      @RequestParam(required = false) Boolean downloadAllowed, @RequestParam(required = false) String notes,
      @RequestParam(required = false) String group, @RequestParam(required = false) String entities,
      @RequestParam(required = false) String folder) throws IOException {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    if (title != null && title.length() > 120) throw new IllegalArgumentException("title");
    UUID folderId = folder(folder);
    String entitiesJson = EntityTag.toJson(EntityTag.sanitize(EntityTag.parse(entities)));
    UUID id;
    if (file != null && !file.isEmpty() && com.knowledgebridge.media.MediaTypes.kindFor(file.getOriginalFilename()).isPresent()) {
      try (var in = file.getInputStream()) {
        id = media.submit(group(group), title, description, Boolean.TRUE.equals(downloadAllowed), file.getOriginalFilename(),
            in, user.id(), entitiesJson);
      }
      // A recording is indexed only after transcription, long after this line, so its pages already carry the path.
      repository.setFolder(id, folderId);
      audit.record(user.id(), "knowledge.media.upload", id.toString(), file.getOriginalFilename());
    } else if (file != null && !file.isEmpty()) {
      id = ingestion.submitFile(group(group), title, description, Boolean.TRUE.equals(downloadAllowed),
          file.getOriginalFilename(), file.getContentType(), file.getBytes(), user.id(), entitiesJson, folderId);
    } else {
      if (title == null || title.isBlank() || notes == null || notes.isBlank()) throw new IllegalArgumentException("note");
      id = ingestion.submitNote(group(group), title.strip(), description, Boolean.TRUE.equals(downloadAllowed),
          notes, user.id(), entitiesJson, folderId);
    }
    return ResponseEntity.status(HttpStatus.CREATED).body(view(repository.find(id).orElseThrow()));
  }

  @PutMapping("/{id}")
  Item update(@PathVariable String id, @Valid @RequestBody NoteInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    Row row = readable(id, user);
    if (row.locked()) throw new IllegalArgumentException("locked");
    String moveTo = input.group() == null || input.group().isBlank() ? null : group(input.group());
    String entitiesJson = input.entities() == null ? null : EntityTag.toJson(EntityTag.sanitize(input.entities()));
    if (row.workspace()) {
      ingestion.saveWorkspace(row.id(), input.title().strip(), input.description(), Boolean.TRUE.equals(input.downloadAllowed()),
          input.content(), entitiesJson, moveTo, List.of(), List.of(), false);
    } else {
      ingestion.revise(row.id(), input.title().strip(), input.description(),
          Boolean.TRUE.equals(input.downloadAllowed()), row.isNote() ? input.content() : null, entitiesJson, moveTo);
    }
    if (moveTo != null && !moveTo.equals(row.groupId())) audit.record(user.id(), "knowledge.move", id, row.groupId() + " -> " + moveTo);
    return view(repository.find(row.id()).orElseThrow());
  }

  static final int MAX_FILES = 20;

  private static List<KnowledgeRepository.Upload> uploads(List<MultipartFile> files) throws IOException {
    List<KnowledgeRepository.Upload> out = new ArrayList<>();
    for (MultipartFile file : files == null ? List.<MultipartFile>of() : files) {
      if (file.isEmpty()) continue;
      out.add(IngestionService.checkedUpload(file.getOriginalFilename(), file.getContentType(), file.getBytes()));
    }
    if (out.size() > MAX_FILES) throw new IllegalArgumentException("too-many-files");
    return out;
  }

  /** A workspace: notes and/or any number of files under one title, indexed together. */
  @PostMapping("/workspaces")
  ResponseEntity<Item> createWorkspace(@RequestParam(required = false) List<MultipartFile> files,
      @RequestParam(required = false) String title, @RequestParam(required = false) String description,
      @RequestParam(required = false) Boolean downloadAllowed, @RequestParam(required = false) String notes,
      @RequestParam(required = false) String group, @RequestParam(required = false) String entities,
      @RequestParam(required = false) String folder) throws IOException {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    if (title != null && title.length() > 120) throw new IllegalArgumentException("title");
    if (description != null && description.length() > 500) throw new IllegalArgumentException("description");
    UUID folderId = folder(folder);
    List<KnowledgeRepository.Upload> uploads = uploads(files);
    if (uploads.isEmpty() && (notes == null || notes.isBlank())) throw new IllegalArgumentException("empty-workspace");
    UUID id = ingestion.submitWorkspace(group(group), title, description, Boolean.TRUE.equals(downloadAllowed), notes, uploads,
        user.id(), EntityTag.toJson(EntityTag.sanitize(EntityTag.parse(entities))), folderId);
    return ResponseEntity.status(HttpStatus.CREATED).body(view(repository.find(id).orElseThrow()));
  }

  /**
   * Saves a workspace edit: new notes, files to add, files to remove, and the usual details. A note or a single-file item
   * becomes a workspace when files are added or removed. {@code removeOriginal} drops the file of a single-file item.
   */
  @PutMapping("/{id}/workspace")
  Item saveWorkspace(@PathVariable String id, @RequestParam(required = false) List<MultipartFile> files,
      @RequestParam String title, @RequestParam(required = false) String description,
      @RequestParam(required = false) Boolean downloadAllowed, @RequestParam(required = false) String notes,
      @RequestParam(required = false) String group, @RequestParam(required = false) String entities,
      @RequestParam(required = false) List<String> removeFileIds, @RequestParam(required = false) Boolean removeOriginal)
      throws IOException {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    Row row = readable(id, user);
    if (row.locked()) throw new IllegalArgumentException("locked");
    if (title.isBlank() || title.length() > 120) throw new IllegalArgumentException("title");
    if (description != null && description.length() > 500) throw new IllegalArgumentException("description");
    List<KnowledgeRepository.Upload> uploads = uploads(files);
    List<UUID> removals = new ArrayList<>();
    var existing = row.workspace() ? repository.attachments(row.id()) : List.<KnowledgeRepository.Attachment>of();
    for (String raw : removeFileIds == null ? List.<String>of() : removeFileIds) {
      UUID fileId;
      try {
        fileId = UUID.fromString(raw);
      } catch (IllegalArgumentException e) {
        throw new NotFoundException();
      }
      if (existing.stream().noneMatch(file -> file.id().equals(fileId))) throw new NotFoundException();
      removals.add(fileId);
    }
    boolean dropOriginal = Boolean.TRUE.equals(removeOriginal);
    if (dropOriginal && (row.workspace() || row.fileName() == null)) throw new IllegalArgumentException("no-original");
    String moveTo = group == null || group.isBlank() ? null : group(group);
    String entitiesJson = entities == null ? null : EntityTag.toJson(EntityTag.sanitize(EntityTag.parse(entities)));
    boolean dl = Boolean.TRUE.equals(downloadAllowed);
    if (!row.workspace() && uploads.isEmpty() && removals.isEmpty() && !dropOriginal) {
      // Details only: a note keeps being a note and a single-file item keeps its file.
      ingestion.revise(row.id(), title.strip(), description, dl, row.isNote() && notes != null && !notes.isBlank() ? notes : null,
          entitiesJson, moveTo);
    } else {
      ingestion.saveWorkspace(row.id(), title.strip(), description, dl, notes, entitiesJson, moveTo, uploads, removals, dropOriginal);
    }
    if (moveTo != null && !moveTo.equals(row.groupId())) audit.record(user.id(), "knowledge.move", id, row.groupId() + " -> " + moveTo);
    return view(repository.find(row.id()).orElseThrow());
  }

  /** Replaces the file of a single-file item. */
  @PostMapping("/{id}/replace")
  Item replace(@PathVariable String id, @RequestParam MultipartFile file, @RequestParam(required = false) String title,
      @RequestParam(required = false) String description, @RequestParam(required = false) Boolean downloadAllowed) throws IOException {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    Row row = readable(id, user);
    if (row.locked() || row.workspace() || row.fileName() == null) throw new IllegalArgumentException("not-single-file");
    var upload = IngestionService.checkedUpload(file.getOriginalFilename(), file.getContentType(), file.getBytes());
    ingestion.replaceFile(row.id(), title == null || title.isBlank() ? row.title() : title.strip(),
        description == null ? row.description() : description, downloadAllowed == null ? row.downloadAllowed() : downloadAllowed, upload);
    audit.record(user.id(), "knowledge.replace-file", id, upload.name());
    return view(repository.find(row.id()).orElseThrow());
  }

  /** One file of a workspace; same download rule as the single-file endpoint. */
  @GetMapping("/{id}/files/{fileId}")
  ResponseEntity<byte[]> workspaceFile(@PathVariable String id, @PathVariable String fileId) {
    KbPrincipal user = CurrentUser.require();
    Row row = readable(id, user);
    if (!(user.isAdmin() || row.downloadAllowed())) throw new NotFoundException();
    UUID attachmentId;
    try {
      attachmentId = UUID.fromString(fileId);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
    // A single-file item lists itself as its one attachment (id = document id), so the viewer asks for it here too.
    if (!row.workspace()) {
      if (row.isNote() || !attachmentId.equals(row.id())) throw new NotFoundException();
      return file(id);
    }
    var file = repository.attachments(row.id()).stream().filter(a -> a.id().equals(attachmentId)).findFirst().orElseThrow(NotFoundException::new);
    byte[] data = repository.attachmentBytes(row.id(), attachmentId).orElseThrow(NotFoundException::new);
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file.name()).build().toString())
        .header("X-Content-Type-Options", "nosniff")
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .body(data);
  }

  public record LockInput(boolean locked) {}

  /** Retrieval lock: the item stays in the admin roster but never reaches Search or answers. */
  @PutMapping("/{id}/lock")
  ResponseEntity<Void> lock(@PathVariable String id, @RequestBody LockInput input) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    repository.setLocked(readable(id, user).id(), input.locked());
    audit.record(user.id(), input.locked() ? "knowledge.lock" : "knowledge.unlock", id, null);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/{id}/retry")
  Item retry(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    Row row = readable(id, user);
    if (!"failed".equals(row.status())) throw new IllegalArgumentException("not failed");
    if (com.knowledgebridge.media.MediaTypes.isMediaType(row.type())) media.retry(row.id(), user.id());
    else ingestion.retry(row.id());
    return view(repository.find(row.id()).orElseThrow());
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    ingestion.delete(readable(id, user).id());
    audit.record(user.id(), "knowledge.delete", id, null);
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/{id}/file")
  ResponseEntity<byte[]> file(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    Row row = readable(id, user);
    if (row.isNote() || !(user.isAdmin() || row.downloadAllowed())) throw new NotFoundException();
    byte[] data = repository.fileBytes(row.id()).orElseThrow(NotFoundException::new);
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(row.fileName()).build().toString())
        .header("X-Content-Type-Options", "nosniff")
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .body(data);
  }
}
