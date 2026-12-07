package com.knowledgebridge.library;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * A person's own bookmarks (a question to ask again) and reusable prompts. Every statement is scoped to the signed-in
 * user, so one person can never read, change or delete another's items.
 */
@RestController
@RequestMapping("/api/library/items")
public class LibraryController {
  static final int MAX_PER_KIND = 500;

  static final int MAX_SNAPSHOT_BYTES = 400_000;
  static final int MAX_NOTE_CHARS = 200_000;

  public record Item(String id, String kind, String title, String body, String mode, String tone, String modelId,
      String note, String createdAt, JsonNode snapshot, String content, JsonNode highlights, String updatedAt, String deletedAt, String preview, boolean hasSnapshot) {}

  public record Input(String kind, String title, String body, String mode, String tone, String modelId, String note,
      JsonNode snapshot, String content, JsonNode highlights) {}

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;

  public LibraryController(JdbcClient jdbc, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.mapper = mapper;
  }

  private static UUID id(String raw) {
    try {
      return UUID.fromString(raw);
    } catch (IllegalArgumentException e) {
      throw new NotFoundException();
    }
  }

  private static String clean(String value, int max, boolean required, String reason) {
    String text = value == null ? "" : value.strip();
    if (required && text.isEmpty()) throw new Rejected(reason);
    if (text.length() > max) throw new Rejected(reason);
    return text.isEmpty() ? null : text;
  }

  private Item row(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Item(rs.getString("id"), rs.getString("kind"), rs.getString("title"), rs.getString("body"),
        rs.getString("mode"), rs.getString("tone"), rs.getString("model_id"), rs.getString("note"),
        rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(), snapshot(rs.getString("snapshot")),
        rs.getString("content"), snapshot(rs.getString("highlights")), rs.getObject("updated_at", OffsetDateTime.class).toInstant().toString(),
        rs.getObject("deleted_at", OffsetDateTime.class) == null ? null : rs.getObject("deleted_at", OffsetDateTime.class).toInstant().toString(),
        optionalText(rs, "preview"), optionalFlag(rs, "has_snapshot"));
  }

  private static String optionalText(java.sql.ResultSet rs, String column) {
    try {
      return rs.getString(column);
    } catch (java.sql.SQLException e) {
      return null;
    }
  }

  private static boolean optionalFlag(java.sql.ResultSet rs, String column) {
    try {
      return rs.getBoolean(column);
    } catch (java.sql.SQLException e) {
      return false;
    }
  }

  /** Lists leave the saved answer out (it can be large); each row carries a short preview, and one item can be fetched whole. */
  private static final String LIST_COLUMNS = """
      id, user_id, kind, title, body, mode, tone, model_id, note, NULL::text AS snapshot, content, highlights, created_at, updated_at, deleted_at,
      left(snapshot->'result'->>'answer', 320) AS preview, (snapshot IS NOT NULL) AS has_snapshot""";

  private JsonNode snapshot(String json) {
    if (json == null) return null;
    try {
      return mapper.readTree(json);
    } catch (tools.jackson.core.JacksonException e) {
      return null;
    }
  }

  /** The saved answer is stored as given (it is only ever shown back to its owner) but must be an object of bounded size. */
  private String snapshotJson(JsonNode node) {
    if (node == null || node.isNull()) return null;
    if (!node.isObject()) throw new Rejected("snapshot");
    String json = node.toString();
    if (json.length() > MAX_SNAPSHOT_BYTES) throw new Rejected("snapshot");
    return json;
  }

  @GetMapping
  List<Item> list(@RequestParam(defaultValue = "bookmark") String kind, @RequestParam(defaultValue = "false") boolean trashed) {
    KbPrincipal user = CurrentUser.require();
    if (!kind.equals("bookmark") && !kind.equals("prompt") && !kind.equals("note")) throw new Rejected("kind");
    return jdbc.sql("SELECT " + LIST_COLUMNS + " FROM library_items WHERE user_id = :u AND kind = :k AND deleted_at IS " + (trashed ? "NOT NULL" : "NULL") + " ORDER BY " + (trashed ? "deleted_at" : "updated_at") + " DESC, created_at DESC LIMIT 500")
        .param("u", user.id()).param("k", kind).query((rs, i) -> row(rs)).list();
  }

  @GetMapping("/{id}")
  Item one(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    return jdbc.sql("SELECT * FROM library_items WHERE id = :id AND user_id = :u").param("id", id(id)).param("u", user.id())
        .query((rs, i) -> row(rs)).optional().orElseThrow(NotFoundException::new);
  }

  private Input checked(Input in) {
    String kind = in.kind();
    if (!"bookmark".equals(kind) && !"prompt".equals(kind) && !"note".equals(kind)) throw new Rejected("kind");
    String mode = in.mode();
    if (mode != null && !mode.equals("search") && !mode.equals("synthesis")) throw new Rejected("mode");
    return new Input(kind, clean(in.title(), 200, true, "title"), clean(in.body(), 2000, true, "body"), mode,
        clean(in.tone(), 40, false, "tone"), clean(in.modelId(), 200, false, "model"), clean(in.note(), 1000, false, "note"),
        in.snapshot(), in.content() != null && in.content().length() > MAX_NOTE_CHARS ? reject("content") : in.content(), highlights(in.highlights()));
  }

  private static String reject(String reason) {
    throw new Rejected(reason);
  }

  /** Words and phrases the person marked in a saved answer: at most 100 short texts. */
  private static JsonNode highlights(JsonNode node) {
    if (node == null || node.isNull()) return null;
    if (!node.isArray() || node.size() > 100) throw new Rejected("highlights");
    for (JsonNode item : node) if (!item.isTextual() || item.asText().length() > 300) throw new Rejected("highlights");
    return node;
  }

  @PostMapping
  ResponseEntity<Item> create(@RequestBody Input input) {
    KbPrincipal user = CurrentUser.require();
    Input in = checked(input);
    long existing = jdbc.sql("SELECT count(*) FROM library_items WHERE user_id = :u AND kind = :k AND deleted_at IS NULL")
        .param("u", user.id()).param("k", in.kind()).query(Long.class).single();
    if (existing >= MAX_PER_KIND) throw new Rejected("library-full");
    if ("bookmark".equals(in.kind())) {
      // Bookmarking the same question again returns the existing bookmark instead of piling up copies.
      var same = jdbc.sql("SELECT * FROM library_items WHERE user_id = :u AND kind = 'bookmark' AND deleted_at IS NULL AND lower(body) = lower(:b) LIMIT 1")
          .param("u", user.id()).param("b", in.body()).query((rs, i) -> row(rs)).optional();
      if (same.isPresent()) {
        // Bookmarking again refreshes the saved answer when a newer one is supplied.
        if (in.snapshot() != null) {
          jdbc.sql("UPDATE library_items SET snapshot = CAST(:s AS jsonb), updated_at = now() WHERE id = CAST(:id AS uuid)")
              .param("s", snapshotJson(in.snapshot())).param("id", same.get().id()).update();
          return ResponseEntity.ok(jdbc.sql("SELECT * FROM library_items WHERE id = CAST(:id AS uuid)").param("id", same.get().id())
              .query((rs, i) -> row(rs)).single());
        }
        return ResponseEntity.ok(same.get());
      }
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("""
        INSERT INTO library_items(id, user_id, kind, title, body, mode, tone, model_id, note, snapshot, content, highlights)
        VALUES (:id, :u, :k, :t, :b, :m, :tone, :model, :n, CAST(:s AS jsonb), :c, CAST(:h AS jsonb))""")
        .param("id", id).param("u", user.id()).param("k", in.kind()).param("t", in.title()).param("b", in.body())
        .param("m", in.mode()).param("tone", in.tone()).param("model", in.modelId()).param("n", in.note())
        .param("s", snapshotJson(in.snapshot())).param("c", in.content()).param("h", in.highlights() == null ? null : in.highlights().toString()).update();
    Item created = jdbc.sql("SELECT * FROM library_items WHERE id = :id").param("id", id).query((rs, i) -> row(rs)).single();
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  @PutMapping("/{id}")
  Item update(@PathVariable String id, @RequestBody Input input) {
    KbPrincipal user = CurrentUser.require();
    UUID uuid = id(id);
    Input in = checked(input);
    int changed = jdbc.sql("""
        UPDATE library_items SET title = :t, body = :b, mode = :m, tone = :tone, model_id = :model, note = :n,
               snapshot = COALESCE(CAST(:s AS jsonb), snapshot),
               content = CASE WHEN :cg THEN :c ELSE content END, highlights = CASE WHEN :hg THEN CAST(:h AS jsonb) ELSE highlights END,
               updated_at = now()
         WHERE id = :id AND user_id = :u AND kind = :k AND deleted_at IS NULL""")
        .param("t", in.title()).param("b", in.body()).param("m", in.mode()).param("tone", in.tone())
        .param("model", in.modelId()).param("n", in.note()).param("s", snapshotJson(in.snapshot()))
        .param("cg", in.content() != null).param("c", in.content()).param("hg", in.highlights() != null).param("h", in.highlights() == null ? null : in.highlights().toString()).param("id", uuid).param("u", user.id()).param("k", in.kind()).update();
    if (changed == 0) throw new NotFoundException();
    return jdbc.sql("SELECT * FROM library_items WHERE id = :id").param("id", uuid).query((rs, i) -> row(rs)).single();
  }

  /**
   * Notes and saved answers move to Trash; deleting one that is already in Trash (permanent=true) removes it for good.
   * Prompts have no Trash and are removed at once.
   */
  @DeleteMapping("/{id}")
  ResponseEntity<Void> remove(@PathVariable String id, @RequestParam(defaultValue = "false") boolean permanent) {
    KbPrincipal user = CurrentUser.require();
    UUID uuid = id(id);
    String kind = jdbc.sql("SELECT kind FROM library_items WHERE id = :id AND user_id = :u").param("id", uuid).param("u", user.id())
        .query(String.class).optional().orElseThrow(NotFoundException::new);
    int removed;
    if ("prompt".equals(kind) || permanent) {
      removed = jdbc.sql("DELETE FROM library_items WHERE id = :id AND user_id = :u AND (kind = 'prompt' OR deleted_at IS NOT NULL)")
          .param("id", uuid).param("u", user.id()).update();
    } else {
      removed = jdbc.sql("UPDATE library_items SET deleted_at = now() WHERE id = :id AND user_id = :u AND deleted_at IS NULL")
          .param("id", uuid).param("u", user.id()).update();
    }
    if (removed == 0) throw new NotFoundException();
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/{id}/restore")
  ResponseEntity<Void> restore(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    int restored = jdbc.sql("UPDATE library_items SET deleted_at = NULL, updated_at = now() WHERE id = :id AND user_id = :u AND deleted_at IS NOT NULL")
        .param("id", id(id)).param("u", user.id()).update();
    if (restored == 0) throw new NotFoundException();
    return ResponseEntity.noContent().build();
  }
}
