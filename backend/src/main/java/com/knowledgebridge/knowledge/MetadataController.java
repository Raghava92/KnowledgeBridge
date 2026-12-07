package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * When knowledge items and folders were created and last changed, for their Details view and the chat box's "recent"
 * lists. Only items the reader may read, and folders that hold them (or every folder, for an admin), are returned.
 */
@RestController
@RequestMapping("/api/metadata")
public class MetadataController {
  private final JdbcClient jdbc;
  private final FolderService folders;
  private final KnowledgeRepository repository;
  private final AccessService access;

  /** Creates the controller over the folder tree, the item store and the access rules. */
  public MetadataController(JdbcClient jdbc, FolderService folders, KnowledgeRepository repository, AccessService access) {
    this.jdbc = jdbc;
    this.folders = folders;
    this.repository = repository;
    this.access = access;
  }

  /** Last activity (created or changed, whichever is later) per readable item and visible folder id. */
  public record Recent(Map<String, String> items, Map<String, String> folders) {}

  /** What a knowledge item's Details view shows. */
  public record ItemDetails(String id, String title, String type, String owner, String createdAt, String updatedAt,
      Long fileSize, String mime, String status, String folder, String path) {}

  /** What a folder's Details view shows; {@code items} counts only what the reader may read. */
  public record FolderDetails(String id, String name, String path, String createdAt, String updatedAt, String createdBy,
      int items, int subfolders) {}

  @GetMapping("/recent")
  Recent recent() {
    KbPrincipal user = CurrentUser.require();
    Activity items = readableActivity(user);
    Map<UUID, FolderService.Folder> tree = FolderService.byId(folders.all());
    Set<UUID> visible = visibleFolders(user, items.locations(), tree);
    return new Recent(items.times(), folderActivity(tree, visible, items.locations(), items.times()));
  }

  @GetMapping("/items/{id}")
  ItemDetails item(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    UUID itemId = parse(id);
    KnowledgeRepository.Row row = repository.find(itemId)
        .filter(candidate -> (user.isAdmin() || !candidate.locked()) && access.canRead(user, candidate.groupId()))
        .orElseThrow(NotFoundException::new);
    OffsetDateTime updated = jdbc.sql("SELECT updated_at FROM documents WHERE id = :id").param("id", itemId)
        .query(OffsetDateTime.class).single();
    UUID folder = folders.folderOf(List.of(itemId)).get(itemId);
    String parent = folder == null ? null : FolderService.pathOf(folder, FolderService.byId(folders.all()));
    AttachmentDetails attachment = row.workspace() ? singleAttachment(itemId) : null;
    String originalName = attachment != null ? attachment.name() : row.fileName();
    String leaf = row.title();
    if (originalName != null && !originalName.isBlank()) {
      String original = originalName.replace('\\', '/');
      leaf = original.substring(original.lastIndexOf('/') + 1);
    }
    String path = parent == null || parent.isBlank() ? leaf : parent + " › " + leaf;
    return new ItemDetails(itemId.toString(), row.title(), row.type(), row.owner(), row.createdAt().toString(),
        updated.toInstant().toString(), attachment != null ? Long.valueOf(attachment.size()) : row.fileSize(),
        attachment != null ? attachment.mime() : row.mime(), row.status(), parent, path);
  }

  @GetMapping("/folders/{id}")
  FolderDetails folder(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    UUID folderId = parse(id);
    Activity activity = readableActivity(user);
    Map<UUID, FolderService.Folder> byId = FolderService.byId(folders.all());
    Map<UUID, UUID> locations = activity.locations();
    Set<UUID> visible = visibleFolders(user, locations, byId);
    if (!visible.contains(folderId)) throw new NotFoundException();
    int items = (int) locations.values().stream().filter(folderId::equals).count();
    int subfolders = (int) byId.values().stream().filter(candidate -> visible.contains(candidate.id())
        && folderId.equals(candidate.parentId())).count();
    String changed = folderActivity(byId, visible, locations, activity.times()).get(folderId.toString());
    String[] row = new String[3];
    jdbc.sql("SELECT f.created_at, f.updated_at, u.display_name FROM knowledge_folders f LEFT JOIN users u ON u.id = f.created_by WHERE f.id = :id")
        .param("id", folderId).query(rs -> {
          row[0] = rs.getObject("created_at", OffsetDateTime.class).toInstant().toString();
          row[1] = rs.getObject("updated_at", OffsetDateTime.class).toInstant().toString();
          row[2] = rs.getString("display_name");
        });
    FolderService.Folder folder = byId.get(folderId);
    return new FolderDetails(folderId.toString(), folder.name(), FolderService.pathOf(folderId, byId), row[0], changed != null ? changed : row[1], row[2],
        items, subfolders);
  }

  private record AttachmentDetails(String name, long size, String mime) {}

  private AttachmentDetails singleAttachment(UUID id) {
    var rows = jdbc.sql("SELECT name, size_bytes, mime FROM document_attachments WHERE document_id = :id LIMIT 2")
        .param("id", id).query((rs, i) -> new AttachmentDetails(rs.getString("name"), rs.getLong("size_bytes"),
            rs.getString("mime"))).list();
    return rows.size() == 1 ? rows.getFirst() : null;
  }

  private record Activity(Map<String, String> times, Map<UUID, UUID> locations) {}

  private Activity readableActivity(KbPrincipal user) {
    Map<String, String> timestamps = new HashMap<>();
    Map<UUID, UUID> placements = new HashMap<>();
    Set<String> groups = access.permittedSources(user);
    if (!groups.isEmpty()) {
      jdbc.sql("""
          SELECT id, folder_id, GREATEST(created_at, updated_at) AS at
            FROM documents WHERE deleted_at IS NULL AND group_id IN (:groups) AND (:admin OR NOT locked)
          """).param("groups", groups).param("admin", user.isAdmin()).query(rs -> {
        UUID id = rs.getObject("id", UUID.class);
        UUID folder = rs.getObject("folder_id", UUID.class);
        timestamps.put(id.toString(), rs.getObject("at", OffsetDateTime.class).toInstant().toString());
        if (folder != null) placements.put(id, folder);
      });
    }
    return new Activity(timestamps, placements);
  }

  /** Folders holding something the reader may read, with every folder above them; an admin sees all. */
  private Set<UUID> visibleFolders(KbPrincipal user, Map<UUID, UUID> locations, Map<UUID, FolderService.Folder> byId) {
    if (user.isAdmin()) return byId.keySet();
    Set<UUID> visible = new HashSet<>();
    for (UUID folder : locations.values()) {
      UUID at = folder;
      while (at != null && visible.add(at)) {
        FolderService.Folder current = byId.get(at);
        at = current == null ? null : current.parentId();
      }
    }
    return visible;
  }

  private Map<String, String> folderActivity(Map<UUID, FolderService.Folder> tree, Set<UUID> visible,
      Map<UUID, UUID> locations, Map<String, String> itemTimes) {
    return rollUpActivity(tree, visible, locations, folderTimes(visible), itemTimes);
  }

  static Map<String, String> rollUpActivity(Map<UUID, FolderService.Folder> tree, Set<UUID> visible,
      Map<UUID, UUID> locations, Map<String, String> own, Map<String, String> itemTimes) {
    Map<String, String> activity = new HashMap<>(own);
    visible.forEach(id -> markAncestors(tree, visible, activity, id, own.get(id.toString())));
    locations.forEach((item, folder) -> markAncestors(tree, visible, activity, folder, itemTimes.get(item.toString())));
    return activity;
  }

  private static void markAncestors(Map<UUID, FolderService.Folder> tree, Set<UUID> visible, Map<String, String> activity,
      UUID id, String timestamp) {
    if (timestamp == null) return;
    Set<UUID> seen = new HashSet<>();
    UUID at = id;
    while (at != null && tree.containsKey(at) && visible.contains(at) && seen.add(at)) {
      activity.merge(at.toString(), timestamp, (a, b) -> Instant.parse(a).isAfter(Instant.parse(b)) ? a : b);
      at = tree.get(at).parentId();
    }
  }

  private Map<String, String> folderTimes(Set<UUID> ids) {
    Map<String, String> out = new HashMap<>();
    if (ids.isEmpty()) return out;
    jdbc.sql("SELECT id, GREATEST(created_at, updated_at) AS at FROM knowledge_folders WHERE id IN (:ids)")
        .param("ids", ids).query(rs -> {
      out.put(rs.getObject("id", UUID.class).toString(), rs.getObject("at", OffsetDateTime.class).toInstant().toString());
    });
    return out;
  }

  private static UUID parse(String id) {
    try {
      return UUID.fromString(id);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
  }
}
