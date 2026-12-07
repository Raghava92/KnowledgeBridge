package com.knowledgebridge.query;

import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.ingest.Sections;
import com.knowledgebridge.knowledge.EntityTag;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Links tagged people, projects and teams to the sections that mention them (in the spirit of GraphRAG, Edge et al. 2024,
 * arXiv:2404.16130, built on the entity tags items already carry). Written at ingest from each section's text; read at
 * search time when the question names a known entity, giving one more ranked list for the fusion step. Only items in
 * the asker's readable groups are ever returned.
 */
@Component
public class EntityLinks {
  static final int MAX_PASSAGES = 12;
  static final int MIN_NAME = 3;

  private final JdbcClient jdbc;
  private final JdbcTemplate batch;

  /** Plain wiring. */
  public EntityLinks(JdbcClient jdbc, JdbcTemplate batch) {
    this.jdbc = jdbc;
    this.batch = batch;
  }

  private static boolean mentions(String text, String name) {
    return Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(name) + "(?![\\p{L}\\p{N}])", Pattern.CASE_INSENSITIVE)
        .matcher(text).find();
  }

  /** Replaces the item's mentions: every (section, name or alias) where a tagged entity appears in the section's text. */
  public void record(UUID documentId, String entitiesJson, List<Sections.Section> sections) {
    jdbc.sql("DELETE FROM entity_mentions WHERE document_id = :d").param("d", documentId).update();
    List<EntityTag> tags = EntityTag.parse(entitiesJson);
    if (tags.isEmpty()) return;
    List<Object[]> rows = new ArrayList<>();
    for (EntityTag tag : tags) {
      List<String> names = new ArrayList<>();
      if (tag.name() != null) names.add(tag.name());
      if (tag.aliases() != null) names.addAll(tag.aliases());
      for (String name : names) {
        String key = name == null ? "" : name.strip().toLowerCase(Locale.ROOT);
        if (key.length() < MIN_NAME) continue;
        for (int n = 0; n < sections.size(); n++) {
          if (mentions(sections.get(n).text(), key)) rows.add(new Object[] {documentId, n, key, tag.name(), tag.kind()});
        }
      }
    }
    for (int from = 0; from < rows.size(); from += 500) {
      batch.batchUpdate("INSERT INTO entity_mentions(document_id, ord, name_key, entity, kind) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
          rows.subList(from, Math.min(rows.size(), from + 500)));
    }
  }

  /**
   * Section passages of readable items that mention an entity the question names, grouped by group, most mentions
   * first. Empty when the question names no known entity.
   */
  public Map<String, List<Passage>> passages(String question, Collection<String> groups) {
    if (groups.isEmpty() || question.isBlank()) return Map.of();
    String q = question.toLowerCase(Locale.ROOT);
    List<String> named = jdbc.sql("""
        SELECT DISTINCT m.name_key FROM entity_mentions m JOIN documents d ON d.id = m.document_id
         WHERE d.group_id IN (:g) AND d.deleted_at IS NULL AND length(m.name_key) >= :min AND position(m.name_key IN :q) > 0""")
        .param("g", groups).param("min", MIN_NAME).param("q", q).query(String.class).list()
        .stream().filter(name -> mentions(question, name)).toList();
    if (named.isEmpty()) return Map.of();
    Map<String, List<Passage>> out = new LinkedHashMap<>();
    jdbc.sql("""
        SELECT d.group_id, m.document_id, m.ord, s.page, count(*) AS hits FROM entity_mentions m
          JOIN documents d ON d.id = m.document_id
          JOIN document_sections s ON s.document_id = m.document_id AND s.ord = m.ord
         WHERE m.name_key IN (:n) AND d.group_id IN (:g) AND d.deleted_at IS NULL AND d.status = 'completed' AND NOT d.locked
         GROUP BY d.group_id, m.document_id, m.ord, s.page ORDER BY hits DESC, m.document_id, m.ord LIMIT :max""")
        .param("n", named).param("g", groups).param("max", MAX_PASSAGES)
        .query((rs, i) -> {
          String group = rs.getString(1);
          String slug = GbrainIndex.slug(GbrainIndex.sectionId(rs.getObject(2, UUID.class).toString(), rs.getInt(3)));
          out.computeIfAbsent(group, k -> new ArrayList<>()).add(new Passage(group, slug, -1, rs.getString(4), 0.5));
          return null;
        }).list();
    return out;
  }
}
