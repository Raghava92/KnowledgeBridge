package com.knowledgebridge.query;

import com.knowledgebridge.knowledge.ContentHashes;
import com.knowledgebridge.knowledge.DuplicateService;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * When two retrieved items are versions of the same thing (near-duplicate text, or the same title apart from a version or
 * year such as "pricing-2025" and "pricing-2026"), the newer one is moved directly above the older one, so an answer is
 * built on the current version first. Nothing is dropped: the older version stays in the list, below the newer one.
 */
@Component
public class VersionPreference {
  private final JdbcClient jdbc;

  /** Plain wiring. */
  public VersionPreference(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** The title without version markers (v2, version 3, rev4, 2025, dates) and punctuation, for comparing series. */
  static String series(String title) {
    String t = title.toLowerCase(Locale.ROOT).replaceAll("\\.[a-z0-9]{2,5}$", "")
        .replaceAll("\\b(v|ver|version|rev|revision)\\s*\\d+(\\.\\d+)*\\b", " ")
        .replaceAll("\\b(19|20)\\d{2}(-\\d{2}){0,2}\\b", " ")
        .replaceAll("[^\\p{L}\\p{N}]+", " ").strip();
    return t;
  }

  static boolean sameSeries(String a, String b) {
    String sa = series(a);
    return !sa.isEmpty() && sa.equals(series(b)) && !a.equalsIgnoreCase(b);
  }

  private Map<UUID, Long> simhashes(Collection<UUID> ids) {
    Map<UUID, Long> out = new HashMap<>();
    if (ids.isEmpty()) return out;
    jdbc.sql("SELECT id, simhash FROM documents WHERE id IN (:ids) AND simhash IS NOT NULL").param("ids", ids)
        .query((rs, i) -> out.put(rs.getObject(1, UUID.class), rs.getLong(2))).list();
    return out;
  }

  /** Reorders {@code items} (best first) so that a newer version never sits below an older version of itself. */
  public <T> List<T> prefer(List<T> items, Function<T, Row> row) {
    if (items.size() < 2) return items;
    Map<UUID, Long> hashes = simhashes(items.stream().map(i -> row.apply(i).id()).toList());
    List<T> out = new ArrayList<>(items);
    for (int pass = 0; pass < out.size(); pass++) {
      boolean moved = false;
      for (int older = 0; older < out.size() && !moved; older++) {
        for (int newer = older + 1; newer < out.size(); newer++) {
          Row a = row.apply(out.get(older));
          Row b = row.apply(out.get(newer));
          if (!b.createdAt().isAfter(a.createdAt()) || !versions(a, b, hashes)) continue;
          out.add(older, out.remove(newer));
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }
    return out;
  }

  private static boolean versions(Row a, Row b, Map<UUID, Long> hashes) {
    if (sameSeries(a.title(), b.title())) return true;
    Long ha = hashes.get(a.id());
    Long hb = hashes.get(b.id());
    return ha != null && hb != null && ContentHashes.distance(ha, hb) <= DuplicateService.NEAR_MAX_DISTANCE;
  }
}
