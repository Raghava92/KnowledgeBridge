package com.knowledgebridge.query;

import com.knowledgebridge.models.ModelService;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Keeps sensitive knowledge away from models it must not reach. Restricted documents go only to a locally hosted model;
 * confidential ones also to a model the admin flagged as zero-retention. Everything else is open to any model. The gate
 * removes what a model may not see before any text is built into a request.
 */
@Component
public class ClassificationGate {
  /** The levels a document may carry, least to most sensitive; the same list the database constraint accepts. */
  public static final List<String> LEVELS = List.of("public", "internal", "confidential", "restricted");

  private final JdbcClient jdbc;

  /** Reads classifications and the zero-retention flag straight from PostgreSQL on each call; nothing is cached. */
  public ClassificationGate(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** The rule itself, kept free of the database so it can be tested on its own. */
  public static boolean allows(String level, boolean localModel, boolean zeroRetention) {
    return switch (level) {
      case "public", "internal" -> true;
      case "confidential" -> localModel || zeroRetention;
      default -> localModel; // restricted, and anything unrecognised, is treated as the strictest level
    };
  }

  /** Document id to classification; an id with no row is treated as restricted, never as open. */
  public Map<String, String> classify(Collection<String> documentIds) {
    Map<String, String> levels = new HashMap<>();
    if (documentIds.isEmpty()) return levels;
    List<java.util.UUID> ids = documentIds.stream().map(id -> {
      try {
        return java.util.UUID.fromString(id);
      } catch (IllegalArgumentException e) {
        return null;
      }
    }).filter(java.util.Objects::nonNull).toList();
    jdbc.sql("SELECT id, classification FROM documents WHERE id IN (:ids)").param("ids", ids)
        .query((rs, i) -> {
          levels.put(rs.getObject("id", java.util.UUID.class).toString(), rs.getString("classification"));
          return 0;
        }).list();
    for (String id : documentIds) levels.putIfAbsent(id, "restricted");
    return levels;
  }

  /** Whether the admin flagged this model as keeping nothing; false for an unknown or malformed id. */
  public boolean zeroRetention(String modelId) {
    try {
      return jdbc.sql("SELECT zero_retention FROM models WHERE id = :id").param("id", java.util.UUID.fromString(modelId))
          .query(Boolean.class).optional().orElse(false);
    } catch (IllegalArgumentException e) {
      return false;
    }
  }

  /** The items whose document this model may be shown, in their original order. */
  public <T> List<T> permitted(ModelService.Selected model, List<T> items, Function<T, String> documentId) {
    if (items.isEmpty()) return items;
    boolean local = "local".equals(model.target().hosting());
    boolean zero = !local && zeroRetention(model.id().toString());
    Map<String, String> levels = classify(items.stream().map(documentId).toList());
    return items.stream().filter(item -> allows(levels.get(documentId.apply(item)), local, zero)).toList();
  }
}
