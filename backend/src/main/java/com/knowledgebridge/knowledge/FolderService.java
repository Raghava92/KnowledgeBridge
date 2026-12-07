package com.knowledgebridge.knowledge;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Knowledge folders: a tree that groups related items. Folders hold no access rules of their own; every item keeps its
 * access group, so a folder only ever shows a person the items they may read. The folder path ("HR › Policies") is part
 * of each indexed page, so changing a folder's name or place re-indexes the items under it.
 */
@Service
public class FolderService {
  /** Deepest allowed nesting; deeper uploads are folded into the last level. */
  public static final int MAX_DEPTH = 8;
  /** Separator used in display paths and in the indexed context line. */
  public static final String SEPARATOR = " › ";

  /** One folder as stored, with the people, projects and teams it is about. */
  public record Folder(UUID id, UUID parentId, String name, String description, List<EntityTag> entities) {}

  private final JdbcClient jdbc;

  public FolderService(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Every folder, parents before children is not guaranteed; callers build the tree by id. */
  public List<Folder> all() {
    return jdbc.sql("""
        SELECT id, parent_id, name, description, entities::text AS entities FROM knowledge_folders
         WHERE deleted_at IS NULL ORDER BY lower(name)""")
        .query((rs, i) -> new Folder(rs.getObject("id", UUID.class), rs.getObject("parent_id", UUID.class),
            rs.getString("name"), rs.getString("description"), EntityTag.parse(rs.getString("entities")))).list();
  }

  /** The folder of each given document that has one. */
  public Map<UUID, UUID> folderOf(Collection<UUID> documentIds) {
    Map<UUID, UUID> out = new HashMap<>();
    if (documentIds.isEmpty()) return out;
    jdbc.sql("SELECT id, folder_id FROM documents WHERE folder_id IS NOT NULL AND id IN (:ids)").param("ids", documentIds)
        .query(rs -> { out.put(rs.getObject("id", UUID.class), rs.getObject("folder_id", UUID.class)); });
    return out;
  }

  /** Where each given item lives: its folder and, for synced items, the plugin and source key it came from. */
  public Map<UUID, com.knowledgebridge.query.SearchScope.Placement> placements(Collection<UUID> documentIds) {
    Map<UUID, com.knowledgebridge.query.SearchScope.Placement> out = new HashMap<>();
    if (documentIds.isEmpty()) return out;
    jdbc.sql("SELECT id, folder_id, external_provider, external_key FROM documents WHERE id IN (:ids)").param("ids", documentIds)
        .query(rs -> {
          out.put(rs.getObject("id", UUID.class), new com.knowledgebridge.query.SearchScope.Placement(
              rs.getObject("id", UUID.class), rs.getObject("folder_id", UUID.class), rs.getString("external_provider"), rs.getString("external_key")));
        });
    return out;
  }

  /** The display path of a folder, root first ("HR › Policies"), or empty for none or an unknown id. */
  public String path(UUID folderId) {
    if (folderId == null) return "";
    return pathOf(folderId, byId(all()));
  }

  /** The folder path of each given document that is in a folder ("HR › Policies"), from one read of the folder tree. */
  public Map<UUID, String> pathsFor(Collection<UUID> documentIds) {
    Map<UUID, String> out = new HashMap<>();
    Map<UUID, UUID> placed = folderOf(documentIds);
    if (placed.isEmpty()) return out;
    Map<UUID, Folder> tree = byId(all());
    placed.forEach((document, folder) -> out.put(document, pathOf(folder, tree)));
    return out;
  }

  /** The folder path of one document, or empty when it is in no folder. */
  public String pathForDocument(UUID documentId) {
    return path(folderOf(List.of(documentId)).get(documentId));
  }

  /**
   * The entity tags a document carries from its folder and every folder above it, nearest first, without repeats of the
   * same entity; empty when it is in no folder.
   */
  public List<EntityTag> entitiesForDocument(UUID documentId) {
    UUID folderId = folderOf(List.of(documentId)).get(documentId);
    if (folderId == null) return List.of();
    Map<UUID, Folder> folders = byId(all());
    Map<String, EntityTag> out = new LinkedHashMap<>();
    Set<UUID> seen = new HashSet<>();
    for (UUID at = folderId; at != null && seen.add(at) && folders.containsKey(at); at = folders.get(at).parentId()) {
      for (EntityTag tag : folders.get(at).entities()) {
        out.putIfAbsent(tag.kind() + ":" + tag.name().toLowerCase(java.util.Locale.ROOT), tag);
      }
    }
    return List.copyOf(out.values());
  }

  static String pathOf(UUID folderId, Map<UUID, Folder> folders) {
    List<String> names = new ArrayList<>();
    Set<UUID> seen = new HashSet<>();
    for (UUID at = folderId; at != null && seen.add(at) && folders.containsKey(at); at = folders.get(at).parentId()) {
      names.add(0, folders.get(at).name());
    }
    return String.join(SEPARATOR, names);
  }

  static Map<UUID, Folder> byId(List<Folder> folders) {
    Map<UUID, Folder> out = new LinkedHashMap<>();
    for (Folder folder : folders) out.put(folder.id(), folder);
    return out;
  }

  /**
   * Folders tagged with any of these entity names (name, alias, e-mail, team or project, ignoring case), with their
   * subfolders: a folder's tags describe everything inside it.
   */
  public Set<UUID> taggedWith(Collection<String> names) {
    Set<String> wanted = new HashSet<>();
    for (String name : names) if (name != null && !name.isBlank()) wanted.add(name.strip().toLowerCase(java.util.Locale.ROOT));
    Set<UUID> out = new HashSet<>();
    if (wanted.isEmpty()) return out;
    for (Folder folder : all()) {
      if (folder.entities().stream().anyMatch(tag -> tag.names().stream().anyMatch(wanted::contains))) out.addAll(subtree(folder.id()));
    }
    return out;
  }

  /** The folder and every folder below it. */
  public Set<UUID> subtree(UUID root) {
    Set<UUID> out = new HashSet<>();
    if (root == null) return out;
    List<Folder> folders = all();
    out.add(root);
    boolean grew = true;
    while (grew) {
      grew = false;
      for (Folder folder : folders) {
        if (folder.parentId() != null && out.contains(folder.parentId()) && out.add(folder.id())) grew = true;
      }
    }
    return out;
  }

  /**
   * The folders a question names, with their subfolders. A name counts as a whole word or phrase, ignoring case and
   * punctuation; names under four letters ("HR") count only when the question also says "folder", so short names do
   * not match by accident.
   */
  public Set<UUID> mentionedIn(String question) {
    String text = " " + words(question) + " ";
    boolean saysFolder = text.contains(" folder ") || text.contains(" folders ");
    Set<UUID> out = new HashSet<>();
    for (Folder folder : all()) {
      String name = words(folder.name());
      if (name.isEmpty() || (name.length() < 4 && !saysFolder)) continue;
      if (text.contains(" " + name + " ")) out.addAll(subtree(folder.id()));
    }
    return out;
  }

  static String words(String text) {
    return text == null ? "" : text.toLowerCase(java.util.Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").strip();
  }

  /** The folder with this id, or empty. */
  public Optional<Folder> find(UUID id) {
    return all().stream().filter(folder -> folder.id().equals(id)).findFirst();
  }

  /** Creates a folder; rejects a blank or over-long name, a slash, an unknown parent and a duplicate sibling name. */
  @Transactional
  public Folder create(String name, UUID parentId, String description, List<EntityTag> entities, long userId) {
    String clean = name(name);
    List<EntityTag> tags = EntityTag.sanitize(entities);
    if (parentId != null && find(parentId).isEmpty()) throw new IllegalArgumentException("parent");
    if (parentId != null && depth(parentId) >= MAX_DEPTH) throw new IllegalArgumentException("too_deep");
    try {
      UUID id = jdbc.sql("""
          INSERT INTO knowledge_folders(parent_id, name, description, entities, created_by)
          VALUES (:p, :n, :d, CAST(:e AS jsonb), :u) RETURNING id""")
          .param("p", parentId).param("n", clean).param("d", description(description)).param("e", EntityTag.toJson(tags))
          .param("u", userId).query(UUID.class).single();
      return new Folder(id, parentId, clean, description(description), tags);
    } catch (DuplicateKeyException e) {
      throw new IllegalArgumentException("folder_exists");
    }
  }

  /**
   * Renames, describes or moves a folder. Moving it under itself or one of its own subfolders is rejected. Returns the
   * documents whose folder path changed, for re-indexing.
   */
  @Transactional
  public List<UUID> update(UUID id, String name, UUID parentId, String description, List<EntityTag> entities) {
    Folder current = find(id).orElseThrow(() -> new IllegalArgumentException("folder"));
    if (parentId != null && (find(parentId).isEmpty() || subtree(id).contains(parentId))) {
      throw new IllegalArgumentException("parent");
    }
    String clean = name(name);
    List<EntityTag> tags = entities == null ? current.entities() : EntityTag.sanitize(entities);
    try {
      jdbc.sql("UPDATE knowledge_folders SET name = :n, parent_id = :p, description = :d, entities = CAST(:e AS jsonb) WHERE id = :id")
          .param("n", clean).param("p", parentId).param("d", description(description))
          .param("e", EntityTag.toJson(tags)).param("id", id).update();
    } catch (DuplicateKeyException e) {
      throw new IllegalArgumentException("folder_exists");
    }
    // Items carry their folders' path and tags in the indexed text, so either change re-indexes everything inside.
    boolean pathChanged = !clean.equals(current.name()) || !java.util.Objects.equals(parentId, current.parentId());
    return pathChanged || !tags.equals(current.entities()) ? documentsIn(subtree(id)) : List.of();
  }

  /** A folder deletion waiting in Trash: the folder that was deleted and how much went with it. */
  public record TrashedFolder(UUID id, String name, String path, java.time.Instant trashedAt, int folders, int items) {}

  /**
   * Moves a folder and its subfolders to Trash. Returns the live items inside them, which the caller trashes and marks
   * with {@link #markTrashedWith}, so restoring the folder brings back exactly these.
   */
  @Transactional
  public List<UUID> trash(UUID id) {
    Set<UUID> tree = subtree(id);
    List<UUID> inside = documentsIn(tree);
    jdbc.sql("UPDATE knowledge_folders SET deleted_at = now(), trash_root = :r WHERE id IN (:t) AND deleted_at IS NULL")
        .param("r", id).param("t", tree).update();
    return inside;
  }

  /** Records that these trashed items went to Trash with folder {@code root}. */
  public void markTrashedWith(Collection<UUID> documents, UUID root) {
    if (documents.isEmpty()) return;
    jdbc.sql("UPDATE documents SET trashed_with_folder = :r WHERE id IN (:d) AND deleted_at IS NOT NULL")
        .param("r", root).param("d", documents).update();
  }

  /** Folder deletions in Trash, newest first. */
  public List<TrashedFolder> trashed() {
    Map<UUID, Folder> live = byId(all());
    return jdbc.sql("""
        SELECT f.id, f.name, f.parent_id, f.deleted_at,
               (SELECT count(*) FROM knowledge_folders c WHERE c.trash_root = f.id) AS folders,
               (SELECT count(*) FROM documents d WHERE d.trashed_with_folder = f.id AND d.deleted_at IS NOT NULL) AS items
          FROM knowledge_folders f WHERE f.deleted_at IS NOT NULL AND f.trash_root = f.id ORDER BY f.deleted_at DESC""")
        .query((rs, i) -> {
          UUID parent = rs.getObject("parent_id", UUID.class);
          String above = parent == null ? "" : pathOf(parent, live);
          String name = rs.getString("name");
          return new TrashedFolder(rs.getObject("id", UUID.class), name, above.isEmpty() ? name : above + SEPARATOR + name,
              rs.getObject("deleted_at", java.time.OffsetDateTime.class).toInstant(), rs.getInt("folders"), rs.getInt("items"));
        }).list();
  }

  /**
   * Brings a trashed folder tree back. A parent that was trashed or deleted since is replaced by the top level; a name
   * taken meanwhile gets " (restored)". Returns the items to restore, which the caller untrashes.
   */
  @Transactional
  public List<UUID> restore(UUID root) {
    Map<String, Object> folder = jdbc.sql(
        "SELECT name, parent_id FROM knowledge_folders WHERE id = :r AND trash_root = :r AND deleted_at IS NOT NULL")
        .param("r", root).query().singleRow();
    UUID wanted = (UUID) folder.get("parent_id");
    UUID parent = wanted != null && find(wanted).isPresent() ? wanted : null;
    String name = (String) folder.get("name");
    boolean taken = all().stream().anyMatch(f -> java.util.Objects.equals(f.parentId(), parent) && words(f.name()).equals(words(name)));
    String restored = taken ? (name.length() > 108 ? name.substring(0, 108) : name) + " (restored)" : name;
    // The name is set while the folder is still in Trash, so the unique sibling-name index never sees two live folders of one name.
    jdbc.sql("UPDATE knowledge_folders SET name = :n, parent_id = :p WHERE id = :r")
        .param("n", restored).param("p", parent).param("r", root).update();
    jdbc.sql("UPDATE knowledge_folders SET deleted_at = NULL, trash_root = NULL WHERE trash_root = :r").param("r", root).update();
    return jdbc.sql("UPDATE documents SET trashed_with_folder = NULL WHERE trashed_with_folder = :r AND deleted_at IS NOT NULL RETURNING id")
        .param("r", root).query(UUID.class).list();
  }

  /** The trashed items that went with folder {@code root}, for a permanent delete. */
  public List<UUID> trashedWith(UUID root) {
    return jdbc.sql("SELECT id FROM documents WHERE trashed_with_folder = :r AND deleted_at IS NOT NULL").param("r", root)
        .query(UUID.class).list();
  }

  /** Deletes a trashed folder tree for good (the caller purges its items first). */
  public void purge(UUID root) {
    jdbc.sql("DELETE FROM knowledge_folders WHERE id = :r AND deleted_at IS NOT NULL").param("r", root).update();
  }

  /** Trashed folder trees older than {@code days}. */
  public List<UUID> expired(int days) {
    return jdbc.sql("""
        SELECT id FROM knowledge_folders WHERE deleted_at IS NOT NULL AND trash_root = id
           AND deleted_at < now() - make_interval(days => :d)""").param("d", days).query(UUID.class).list();
  }

  /**
   * An item restored on its own while its folder is still in Trash goes to the top level, so it is never filed in a
   * folder nobody can see.
   */
  public void detachFromTrashedFolder(UUID document) {
    jdbc.sql("""
        UPDATE documents SET trashed_with_folder = NULL,
               folder_id = CASE WHEN folder_id IN (SELECT id FROM knowledge_folders WHERE deleted_at IS NOT NULL)
                           THEN NULL ELSE folder_id END
         WHERE id = :d""").param("d", document).update();
  }

  /**
   * Merges folder {@code source} into {@code target}: its items (in Trash too) and subfolders move into the target, a
   * subfolder whose name the target already has is merged into that one in the same way, the source's entity tags join
   * the target's, and the emptied source is removed. A folder cannot be merged into itself or into one of its own
   * subfolders. Returns the items whose folder path changed, for re-indexing.
   */
  @Transactional
  public List<UUID> merge(UUID source, UUID target) {
    if (source.equals(target)) throw new IllegalArgumentException("merge-self");
    if (find(source).isEmpty() || find(target).isEmpty()) throw new IllegalArgumentException("folder");
    Set<UUID> tree = subtree(source);
    if (tree.contains(target)) throw new IllegalArgumentException("merge-into-subfolder");
    List<UUID> moved = documentsIn(tree);
    mergeInto(source, target);
    return moved;
  }

  private void mergeInto(UUID source, UUID target) {
    jdbc.sql("UPDATE documents SET folder_id = :t WHERE folder_id = :s").param("t", target).param("s", source).update();
    Map<UUID, Folder> live = byId(all());
    for (Folder child : live.values().stream().filter(f -> source.equals(f.parentId())).toList()) {
      Folder same = live.values().stream().filter(f -> target.equals(f.parentId()) && words(f.name()).equals(words(child.name())))
          .findFirst().orElse(null);
      if (same != null) mergeInto(child.id(), same.id());
      else jdbc.sql("UPDATE knowledge_folders SET parent_id = :t WHERE id = :c").param("t", target).param("c", child.id()).update();
    }
    // Subfolders already in Trash follow too, so restoring them later puts them under the merged folder.
    jdbc.sql("UPDATE knowledge_folders SET parent_id = :t WHERE parent_id = :s AND deleted_at IS NOT NULL")
        .param("t", target).param("s", source).update();
    Folder from = live.get(source);
    Folder into = live.get(target);
    if (from != null && into != null && !from.entities().isEmpty()) {
      Map<String, EntityTag> tags = new LinkedHashMap<>();
      for (EntityTag tag : into.entities()) tags.put(tag.kind() + ":" + tag.name().toLowerCase(java.util.Locale.ROOT), tag);
      for (EntityTag tag : from.entities()) tags.putIfAbsent(tag.kind() + ":" + tag.name().toLowerCase(java.util.Locale.ROOT), tag);
      jdbc.sql("UPDATE knowledge_folders SET entities = CAST(:e AS jsonb) WHERE id = :t")
          .param("e", EntityTag.toJson(List.copyOf(tags.values()))).param("t", target).update();
    }
    jdbc.sql("DELETE FROM knowledge_folders WHERE id = :s").param("s", source).update();
  }

  /** Puts the given documents in a folder (null: the top level). Returns the documents that actually moved. */
  @Transactional
  public List<UUID> move(Collection<UUID> documentIds, UUID folderId) {
    if (documentIds.isEmpty()) return List.of();
    if (folderId != null && find(folderId).isEmpty()) throw new IllegalArgumentException("folder");
    return jdbc.sql("""
        UPDATE documents SET folder_id = :f WHERE id IN (:ids) AND deleted_at IS NULL AND folder_id IS DISTINCT FROM :f
        RETURNING id""").param("f", folderId).param("ids", documentIds).query(UUID.class).list();
  }

  /**
   * Finds or creates each folder of a slash-separated path ("Specs/2025/Q1") under {@code parentId} and returns the last
   * one. Used by folder uploads, so uploading the same folder twice reuses it.
   */
  @Transactional
  public UUID ensurePath(String path, UUID parentId, long userId) {
    String[] parts = path.replace('\\', '/').split("/");
    UUID at = parentId;
    int depth = parentId == null ? 0 : depth(parentId);
    for (String raw : parts) {
      if (raw.isBlank()) continue;
      if (depth >= MAX_DEPTH) break;
      String part = raw.strip().length() > 120 ? raw.strip().substring(0, 120) : raw.strip();
      UUID parent = at;
      UUID found = jdbc.sql("""
          SELECT id FROM knowledge_folders
           WHERE deleted_at IS NULL AND parent_id IS NOT DISTINCT FROM :p AND lower(btrim(name)) = lower(btrim(:n))""")
          .param("p", parent).param("n", part).query(UUID.class).optional().orElse(null);
      at = found != null ? found : create(part, parent, null, List.of(), userId).id();
      depth++;
    }
    if (at == null) throw new IllegalArgumentException("path");
    return at;
  }

  private int depth(UUID id) {
    Map<UUID, Folder> folders = byId(all());
    int depth = 0;
    Set<UUID> seen = new HashSet<>();
    for (UUID at = id; at != null && seen.add(at) && folders.containsKey(at); at = folders.get(at).parentId()) depth++;
    return depth;
  }

  private List<UUID> documentsIn(Set<UUID> folders) {
    if (folders.isEmpty()) return List.of();
    return jdbc.sql("SELECT id FROM documents WHERE folder_id IN (:f) AND deleted_at IS NULL").param("f", folders)
        .query(UUID.class).list();
  }

  private static String name(String name) {
    String clean = name == null ? "" : name.strip();
    if (clean.isEmpty() || clean.length() > 120 || clean.contains("/")) throw new IllegalArgumentException("name");
    return clean;
  }

  private static String description(String description) {
    if (description == null || description.isBlank()) return null;
    if (description.length() > 500) throw new IllegalArgumentException("description");
    return description.strip();
  }
}
