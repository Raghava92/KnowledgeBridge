package com.knowledgebridge.media;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.web.NotFoundException;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Recording status and playback. Anyone who may read an item may play its recording (the player is how a citation opens the
 * moment it quotes); range requests are served so the browser can seek. Cancel and retry are for administrators.
 */
@RestController
@RequestMapping("/api/knowledge")
public class MediaController {
  /**
   * What the Knowledge list and the transcript view show for one recording. {@code elapsedSeconds} is how long the current
   * run has been working (preparing audio or transcribing), counted by the server; null while queued, paused or finished.
   */
  public record Status(String id, String kind, String phase, int progress, Integer durationSeconds, String errorCode,
      String language, String engine, long sizeBytes, boolean playable, Long elapsedSeconds) {}

  private final KnowledgeRepository documents;
  private final MediaRepository media;
  private final MediaService service;
  private final AccessService access;

  /** Plain wiring. */
  public MediaController(KnowledgeRepository documents, MediaRepository media, MediaService service, AccessService access) {
    this.documents = documents;
    this.media = media;
    this.service = service;
    this.access = access;
  }

  private Row readable(String rawId, KbPrincipal user) {
    UUID id;
    try {
      id = UUID.fromString(rawId);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
    Row row = documents.find(id).orElseThrow(NotFoundException::new);
    if (!access.canRead(user, row.groupId()) || (row.locked() && !user.isAdmin())) throw new NotFoundException();
    return row;
  }

  private static Status view(MediaRepository.Asset a) {
    return new Status(a.documentId().toString(), a.kind(), a.phase(), a.progress(), a.durationSeconds(), a.errorCode(),
        a.language(), a.engine(), a.sizeBytes(), a.storageName() != null, elapsed(a));
  }

  private static Long elapsed(MediaRepository.Asset a) {
    boolean working = "extracting".equals(a.phase()) || "transcribing".equals(a.phase());
    if (!working || a.startedAt() == null) return null;
    return Math.max(0, java.time.Duration.between(a.startedAt(), java.time.Instant.now()).toSeconds());
  }

  /** Status of every recording the caller may read, keyed by item id. */
  @GetMapping("/media")
  Map<String, Status> statuses() {
    KbPrincipal user = CurrentUser.require();
    List<UUID> ids = documents.list(access.permittedSources(user)).stream()
        .filter(row -> MediaTypes.isMediaType(row.type()) && (user.isAdmin() || !row.locked())).map(Row::id).toList();
    Map<String, Status> out = new java.util.LinkedHashMap<>();
    media.findAll(ids).forEach((id, asset) -> out.put(id.toString(), view(asset)));
    return out;
  }

  @GetMapping("/{id}/media/status")
  Status status(@PathVariable String id) {
    Row row = readable(id, CurrentUser.require());
    return media.find(row.id()).map(MediaController::view).orElseThrow(NotFoundException::new);
  }

  /** Streams the original. Spring answers Range requests for a Resource body with 206 partial content. */
  @GetMapping("/{id}/media")
  ResponseEntity<Resource> play(@PathVariable String id) {
    Row row = readable(id, CurrentUser.require());
    var asset = media.find(row.id()).orElseThrow(NotFoundException::new);
    Path file = service.original(row.id()).orElseThrow(NotFoundException::new);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType(asset.mime()))
        .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline().filename(asset.fileName()).build().toString())
        .header("X-Content-Type-Options", "nosniff")
        .header(HttpHeaders.ACCEPT_RANGES, "bytes")
        .cacheControl(CacheControl.noStore())
        .body(new FileSystemResource(file));
  }

  @PostMapping("/{id}/media/cancel")
  Status cancel(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    Row row = readable(id, user);
    service.cancel(row.id(), user.id());
    return media.find(row.id()).map(MediaController::view).orElseThrow(NotFoundException::new);
  }

  @PostMapping("/{id}/media/retry")
  Status retry(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    Row row = readable(id, user);
    service.retry(row.id(), user.id());
    return media.find(row.id()).map(MediaController::view).orElseThrow(NotFoundException::new);
  }
}
