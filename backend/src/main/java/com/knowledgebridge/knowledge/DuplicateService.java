package com.knowledgebridge.knowledge;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.web.NotFoundException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Finds documents whose text is the same, or nearly the same. Nothing is deleted on its own: an admin keeps one (the others go
 * to Trash, where they can be restored) or leaves the group as it is. Every decision is audited.
 */
@Service
public class DuplicateService {
  /** Of 64 SimHash bits, at most this many may differ for two texts to count as near-duplicates (about 90% alike). */
  public static final int NEAR_MAX_DISTANCE = 6;
  private static final int MIN_CHARS = 200;
  private static final int MAX_CLUSTERS = 200;
  private static final int COMPARE_CHARS = 100_000;
  private static final String NONE = "none"; // marker for text with nothing to compare

  public record Item(UUID id, String groupId, String title, String type, String owner, java.time.Instant createdAt) {}

  public record Cluster(String hash, List<Item> items) {}

  /** Two documents that are almost the same; {@code similarity} is 1 minus the share of differing fingerprint bits. */
  public record Pair(Item first, Item second, double similarity) {}

  /** A stored document that matches text about to be added; 1.0 means the same text. */
  public record Match(UUID id, String title, String groupId, double similarity) {}

  private final JdbcClient jdbc;
  private final IngestionService ingestion;
  private final AuditService audit;

  public DuplicateService(JdbcClient jdbc, IngestionService ingestion, AuditService audit) {
    this.jdbc = jdbc;
    this.ingestion = ingestion;
    this.audit = audit;
  }

  public List<Cluster> clusters() {
    Map<String, List<Item>> byHash = new LinkedHashMap<>();
    jdbc.sql("""
        SELECT d.content_hash, d.id, d.group_id, d.title, d.type, u.display_name AS owner, d.created_at
          FROM documents d JOIN users u ON u.id = d.owner_id
         WHERE d.deleted_at IS NULL AND d.content_hash IN (
                 SELECT content_hash FROM documents
                  WHERE deleted_at IS NULL AND content_hash IS NOT NULL AND content_hash <> :none
                    AND content_hash NOT IN (SELECT content_hash FROM duplicate_ignores)
                  GROUP BY content_hash HAVING count(*) > 1 ORDER BY min(created_at) DESC LIMIT :max)
         ORDER BY d.content_hash, d.created_at""")
        .param("none", NONE).param("max", MAX_CLUSTERS)
        .query((rs, i) -> {
          byHash.computeIfAbsent(rs.getString("content_hash"), k -> new ArrayList<>()).add(new Item(rs.getObject("id", UUID.class),
              rs.getString("group_id"), rs.getString("title"), rs.getString("type"), rs.getString("owner"),
              rs.getObject("created_at", OffsetDateTime.class).toInstant()));
          return 0;
        }).list();
    return byHash.entrySet().stream().map(e -> new Cluster(e.getKey(), e.getValue())).toList();
  }

  private static String nearKey(UUID first, UUID second) {
    return "near:" + first + ":" + second;
  }

  /**
   * Pairs of different texts whose fingerprints differ in at most {@link #NEAR_MAX_DISTANCE} bits, most alike first. It compares
   * every pair in the database; fine for thousands of documents, and the place to make incremental when libraries grow.
   */
  public List<Pair> similarPairs() {
    return jdbc.sql("""
        SELECT a.id AS a_id, a.group_id AS a_group, a.title AS a_title, a.type AS a_type, ua.display_name AS a_owner, a.created_at AS a_at,
               b.id AS b_id, b.group_id AS b_group, b.title AS b_title, b.type AS b_type, ub.display_name AS b_owner, b.created_at AS b_at,
               bit_count((a.simhash # b.simhash)::bit(64)) AS dist
          FROM documents a JOIN documents b ON a.id < b.id
          JOIN users ua ON ua.id = a.owner_id JOIN users ub ON ub.id = b.owner_id
         WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL AND a.simhash IS NOT NULL AND b.simhash IS NOT NULL
           AND a.content_hash <> b.content_hash AND length(a.markdown) >= :min AND length(b.markdown) >= :min
           AND bit_count((a.simhash # b.simhash)::bit(64)) <= :max
           AND NOT EXISTS (SELECT 1 FROM duplicate_ignores i WHERE i.content_hash = 'near:' || a.id || ':' || b.id)
         ORDER BY dist, a.created_at LIMIT :limit""")
        .param("min", MIN_CHARS).param("max", NEAR_MAX_DISTANCE).param("limit", MAX_CLUSTERS)
        .query((rs, i) -> new Pair(
            new Item(rs.getObject("a_id", UUID.class), rs.getString("a_group"), rs.getString("a_title"), rs.getString("a_type"),
                rs.getString("a_owner"), rs.getObject("a_at", OffsetDateTime.class).toInstant()),
            new Item(rs.getObject("b_id", UUID.class), rs.getString("b_group"), rs.getString("b_title"), rs.getString("b_type"),
                rs.getString("b_owner"), rs.getObject("b_at", OffsetDateTime.class).toInstant()),
            1.0 - rs.getInt("dist") / 64.0)).list();
  }

  private int waitingCount;
  private long waitingAt;

  /**
   * How many groups and pairs wait for an admin; shown in System health, which asks once a minute. The pair search compares
   * every document with every other, so the answer is kept for five minutes.
   */
  public synchronized int waiting() {
    long now = System.currentTimeMillis();
    if (waitingAt == 0 || now - waitingAt > 300_000) {
      waitingCount = clusters().size() + similarPairs().size();
      waitingAt = now;
    }
    return waitingCount;
  }

  /** Stored documents that match {@code text} before it is added: the same text, or nearly the same. Never throws on odd text. */
  public List<Match> check(String text) {
    List<Match> matches = new ArrayList<>();
    String hash = ContentHashes.hash(text);
    Long simhash = ContentHashes.simhash(text);
    if (hash == null || simhash == null) return matches;
    jdbc.sql("SELECT id, title, group_id FROM documents WHERE deleted_at IS NULL AND content_hash = :h ORDER BY created_at LIMIT 10")
        .param("h", hash).query((rs, i) -> matches.add(new Match(rs.getObject("id", UUID.class), rs.getString("title"),
            rs.getString("group_id"), 1.0))).list();
    if (text.length() >= MIN_CHARS) {
      jdbc.sql("""
          SELECT id, title, group_id, bit_count((simhash # :s)::bit(64)) AS dist FROM documents
           WHERE deleted_at IS NULL AND simhash IS NOT NULL AND content_hash <> :h AND length(markdown) >= :min
             AND bit_count((simhash # :s)::bit(64)) <= :max ORDER BY dist LIMIT 10""")
          .param("s", simhash).param("h", hash).param("min", MIN_CHARS).param("max", NEAR_MAX_DISTANCE)
          .query((rs, i) -> matches.add(new Match(rs.getObject("id", UUID.class), rs.getString("title"), rs.getString("group_id"),
              1.0 - rs.getInt("dist") / 64.0))).list();
    }
    return matches;
  }

  /** The text of two documents, for a side-by-side comparison; each is cut at {@value #COMPARE_CHARS} characters. */
  public Map<String, Object> compare(UUID first, UUID second) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("first", document(first));
    out.put("second", document(second));
    return out;
  }

  private Map<String, String> document(UUID id) {
    return jdbc.sql("SELECT title, markdown FROM documents WHERE id = :id AND deleted_at IS NULL").param("id", id)
        .query((rs, i) -> {
          String text = rs.getString("markdown");
          return Map.of("id", id.toString(), "title", rs.getString("title"), "text", text.substring(0, Math.min(COMPARE_CHARS, text.length())));
        }).optional().orElseThrow(NotFoundException::new);
  }

  /** Leaves the group as it is; it is not offered again (nothing changed, so there is nothing to undo). */
  public void ignore(String hash, long adminId) {
    requireCluster(hash);
    jdbc.sql("INSERT INTO duplicate_ignores(content_hash, ignored_by) VALUES (:h, :a) ON CONFLICT DO NOTHING")
        .param("h", hash).param("a", adminId).update();
    audit.record(adminId, "duplicates.ignore", hash.substring(0, 12), null);
  }

  /** Leaves a near-duplicate pair as it is. */
  public void ignorePair(UUID first, UUID second, long adminId) {
    // The key uses the order the query itself reports (PostgreSQL compares UUIDs as unsigned bytes; Java compares signed values).
    Pair pair = requirePair(first, second);
    jdbc.sql("INSERT INTO duplicate_ignores(content_hash, ignored_by) VALUES (:h, :a) ON CONFLICT DO NOTHING")
        .param("h", nearKey(pair.first().id(), pair.second().id())).param("a", adminId).update();
    audit.record(adminId, "duplicates.ignore-pair", pair.first().id().toString(), pair.second().id().toString());
  }

  /** Keeps one document of the group and moves the others to Trash. Returns how many were moved. */
  public int keep(String hash, UUID keepId, long adminId) {
    return keep(hash, keepId, adminId, "duplicates.keep");
  }

  /**
   * The scheduled clean-up: in every group of exact copies, keeps the oldest and moves the rest to Trash, where they can be
   * restored until the Trash retention ends. Pairs an administrator chose to keep are listed in duplicate_ignores and are
   * never touched. Near-duplicates are left for a person to compare. Returns how many documents were moved.
   */
  public int keepOldestOfEachCopyGroup() {
    int moved = 0;
    for (Cluster cluster : clusters()) {
      Item oldest = cluster.items().stream().min(java.util.Comparator.comparing(Item::createdAt)).orElseThrow();
      moved += keep(cluster.hash(), oldest.id(), null, "duplicates.auto-keep");
    }
    return moved;
  }

  private int keep(String hash, UUID keepId, Long actor, String action) {
    List<Item> items = requireCluster(hash);
    if (items.stream().noneMatch(i -> i.id().equals(keepId))) throw new NotFoundException();
    int moved = 0;
    for (Item item : items) {
      if (item.id().equals(keepId)) continue;
      ingestion.trash(item.id());
      moved++;
    }
    audit.record(actor, action, hash.substring(0, 12), "kept " + keepId + ", trashed " + moved);
    return moved;
  }

  /** Keeps one of two near-duplicates and moves the other to Trash. */
  public void keepOfPair(UUID keepId, UUID otherId, long adminId) {
    requirePair(keepId, otherId);
    ingestion.trash(otherId);
    audit.record(adminId, "duplicates.keep-pair", keepId.toString(), "trashed " + otherId);
  }

  private Pair requirePair(UUID first, UUID second) {
    return similarPairs().stream().filter(p -> (p.first().id().equals(first) && p.second().id().equals(second))
        || (p.first().id().equals(second) && p.second().id().equals(first))).findFirst().orElseThrow(NotFoundException::new);
  }

  private List<Item> requireCluster(String hash) {
    if (hash == null || !hash.matches("[0-9a-f]{64}")) throw new NotFoundException();
    return clusters().stream().filter(c -> c.hash().equals(hash)).findFirst().map(Cluster::items).orElseThrow(NotFoundException::new);
  }
}
