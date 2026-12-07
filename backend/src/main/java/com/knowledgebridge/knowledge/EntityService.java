package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.web.NotFoundException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Entity tags as a search aid. Only documents the caller may read are considered, locked documents are hidden from
 * non-admins, and every match reports the permitted documents it came from.
 */
@Service
public class EntityService {
  public record Match(EntityTag entity, List<String> sourceIds) {}

  public record Found(List<Match> matches, Map<String, Row> rows) {}

  public record SourceEntity(String id, String name, String kind, long sourceCount) {}

  static final int MAX_MATCHES = 20;

  private final KnowledgeRepository repository;
  private final AccessService access;

  public EntityService(KnowledgeRepository repository, AccessService access) {
    this.repository = repository;
    this.access = access;
  }

  private List<Row> visible(KbPrincipal user) {
    return repository.withEntities(access.permittedSources(user)).stream()
        .filter(row -> user.isAdmin() || !row.locked()).toList();
  }

  static String key(EntityTag tag) {
    return tag.kind() + ":" + tag.name().toLowerCase(Locale.ROOT);
  }

  /** Entities whose name, alias, e-mail, team, project or phone number appears in the question. */
  public Found search(KbPrincipal user, String question) {
    String literal = question == null ? "" : question.strip().toLowerCase(Locale.ROOT);
    if (literal.length() < 2) return new Found(List.of(), Map.of());
    String digits = literal.replaceAll("\\D", "");
    boolean phoneQuery = literal.matches("^[+()\\d\\s.-]+$") && digits.length() >= 6;
    Map<String, Match> groups = new LinkedHashMap<>();
    Map<String, Row> rows = new LinkedHashMap<>();
    for (Row row : visible(user)) {
      for (EntityTag tag : EntityTag.parse(row.entitiesJson())) {
        boolean matched = phoneQuery
            ? tag.phone() != null && tag.phone().replaceAll("\\D", "").contains(digits)
            : tag.names().stream().anyMatch(value -> literal.contains("@") ? value.equals(literal)
                : value.equals(literal) || (value.length() >= 3 && (value.contains(literal) || literal.contains(value))));
        if (!matched) continue;
        Match match = groups.get(EntityTag.toJson(List.of(tag)));
        if (match == null) {
          if (groups.size() >= MAX_MATCHES) continue;
          match = new Match(tag, new ArrayList<>());
          groups.put(EntityTag.toJson(List.of(tag)), match);
        }
        String id = row.id().toString();
        if (!match.sourceIds().contains(id)) match.sourceIds().add(id);
        rows.put(id, row);
      }
    }
    return new Found(List.copyOf(groups.values()), rows);
  }

  /** One entity the # picker offers, with how many readable items and folders carry it. */
  public record Choice(String id, String name, String kind, long items, long folders) {}

  /**
   * Every entity this person can tag a question with: the tags on items they may read, and the tags on folders that
   * hold such an item (admins: every folder). Most used first, then by name.
   */
  public List<Choice> choices(KbPrincipal user, FolderService folders) {
    Map<String, EntityTag> tags = new LinkedHashMap<>();
    Map<String, Long> items = new LinkedHashMap<>();
    Map<String, Long> inFolders = new LinkedHashMap<>();
    List<Row> rows = visible(user);
    for (Row row : rows) {
      for (EntityTag tag : EntityTag.parse(row.entitiesJson())) {
        tags.putIfAbsent(key(tag), tag);
        items.merge(key(tag), 1L, Long::sum);
      }
    }
    List<FolderService.Folder> all = folders.all();
    Map<UUID, FolderService.Folder> byId = FolderService.byId(all);
    java.util.Set<UUID> open = new java.util.HashSet<>();
    if (user.isAdmin()) {
      open.addAll(byId.keySet());
    } else {
      for (UUID folder : folders.folderOf(rows.stream().map(Row::id).toList()).values()) {
        UUID at = folder;
        while (at != null && byId.containsKey(at) && open.add(at)) at = byId.get(at).parentId();
      }
    }
    for (FolderService.Folder folder : all) {
      if (!open.contains(folder.id())) continue;
      for (EntityTag tag : folder.entities()) {
        tags.putIfAbsent(key(tag), tag);
        inFolders.merge(key(tag), 1L, Long::sum);
      }
    }
    return tags.entrySet().stream()
        .map(e -> new Choice(e.getKey(), e.getValue().name(), e.getValue().kind(), items.getOrDefault(e.getKey(), 0L),
            inFolders.getOrDefault(e.getKey(), 0L)))
        .sorted(java.util.Comparator.comparingLong((Choice c) -> -(c.items() + c.folders()))
            .thenComparing(c -> c.name().toLowerCase(Locale.ROOT)))
        .toList();
  }

  /** The tags of one readable source, with how many readable sources share each entity. */
  public List<SourceEntity> forSource(KbPrincipal user, String rawId) {
    UUID id;
    try {
      id = UUID.fromString(rawId);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
    Row row = repository.find(id).orElseThrow(NotFoundException::new);
    if (!access.canRead(user, row.groupId()) || (row.locked() && !user.isAdmin())) throw new NotFoundException();
    Map<String, Long> counts = new LinkedHashMap<>();
    for (Row other : visible(user)) {
      for (EntityTag tag : EntityTag.parse(other.entitiesJson())) counts.merge(key(tag), 1L, Long::sum);
    }
    List<SourceEntity> out = new ArrayList<>();
    for (EntityTag tag : EntityTag.parse(row.entitiesJson())) {
      out.add(new SourceEntity(key(tag), tag.name(), tag.kind(), Math.max(1, counts.getOrDefault(key(tag), 1L))));
    }
    return out;
  }
}
