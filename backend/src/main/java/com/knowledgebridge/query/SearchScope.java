package com.knowledgebridge.query;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Where one question may look, from the @ tags in the chat box: single knowledge items, knowledge folders (each with its
 * subfolders) and plugins,
 * a whole app ("Slack") or one of its sources ("Slack › #general"). An item is in scope when it is filed in one of the
 * folders or was synced from one of the plugin sources. Access rules still apply on top: a scope only ever narrows.
 */
public record SearchScope(Set<UUID> items, Set<UUID> folders, List<Source> sources) {
  /** A plugin, or one source inside it; {@code source} null means everything synced from that plugin. */
  public record Source(String provider, String source) {}

  /** Where one stored item came from: its folder and, for synced items, its plugin and source key ("#general:123"). */
  public record Placement(UUID item, UUID folder, String provider, String key) {
    /** A placement whose item id is not known (only its folder and plugin source are). */
    public Placement(UUID folder, String provider, String key) {
      this(null, folder, provider, key);
    }
  }

  /** A scope of folders and plugin sources only. */
  public SearchScope(Set<UUID> folders, List<Source> sources) {
    this(Set.of(), folders, sources);
  }

  public SearchScope {
    items = Set.copyOf(items);
    folders = Set.copyOf(folders);
    sources = List.copyOf(sources);
  }

  public boolean isEmpty() {
    return items.isEmpty() && folders.isEmpty() && sources.isEmpty();
  }

  /** True when an item with this placement is inside the scope. */
  public boolean contains(Placement placement) {
    if (placement == null) return false;
    if (placement.item() != null && items.contains(placement.item())) return true;
    if (placement.folder() != null && folders.contains(placement.folder())) return true;
    if (placement.provider() == null) return false;
    for (Source wanted : sources) {
      if (!wanted.provider().equals(placement.provider())) continue;
      if (wanted.source() == null) return true;
      if (placement.key() != null && placement.key().startsWith(wanted.source() + ":")) return true;
    }
    return false;
  }

  /**
   * The same test as SQL on a {@code documents} row aliased {@code d}, with its parameters, for searches that run in the
   * database. Parameter names start with {@code scope_} so they never clash with the caller's.
   */
  public Sql sql() {
    List<String> parts = new ArrayList<>();
    List<Object[]> params = new ArrayList<>();
    if (!items.isEmpty()) {
      parts.add("d.id IN (:scope_items)");
      params.add(new Object[] {"scope_items", items});
    }
    if (!folders.isEmpty()) {
      parts.add("d.folder_id IN (:scope_folders)");
      params.add(new Object[] {"scope_folders", folders});
    }
    for (int n = 0; n < sources.size(); n++) {
      Source source = sources.get(n);
      params.add(new Object[] {"scope_p" + n, source.provider()});
      if (source.source() == null) {
        parts.add("d.external_provider = :scope_p" + n);
      } else {
        parts.add("(d.external_provider = :scope_p" + n + " AND d.external_key LIKE :scope_s" + n + ")");
        params.add(new Object[] {"scope_s" + n, source.source().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + ":%"});
      }
    }
    return new Sql(parts.isEmpty() ? "FALSE" : "(" + String.join(" OR ", parts) + ")", params);
  }

  /** A WHERE fragment and its named parameters. */
  public record Sql(String condition, List<Object[]> params) {}
}
