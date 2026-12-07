package com.knowledgebridge.query;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.quality.RetrievalTuning;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Optional;
import java.util.TreeSet;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Reuses a finished answer or search result for the next person who asks the same thing with the same access.
 *
 * <p>Answers: one entry per question, however it is worded. The key covers the normalized question, the exact set of
 * knowledge sources the asker may read and the live retrieval settings; the model and the tone are left out because a
 * reused answer is worded afresh in the asker's tone from its checked facts. Other wordings that {@link CacheVerifier}
 * confirmed ask the same thing are kept as aliases of the entry, never as copies. An entry is used only while every item
 * it cites is unchanged and readable by the asker; after any other change to the library it is re-checked against a new
 * search before use.
 *
 * <p>Search results keep the library version in their key, so any change to the knowledge makes a new one.
 *
 * <p>Nothing here can fail a request: every read or write problem is a miss, and the caller then does the real work.
 */
@Component
public class ResponseCache {
  private static final Logger LOG = LoggerFactory.getLogger(ResponseCache.class);
  private static final int MAX_ENTRIES = 5000;
  private static final int DEFAULT_TTL_HOURS = 24;
  /** A lifetime of 0 means "always": the entry stays until knowledge or access changes, the cache is cleared or it is pruned for space. */
  private static final int ALWAYS_HOURS = 24 * 365 * 100;

  /**
   * One saved payload. {@code key} is its entry's key, {@code question} the wording it was found under (null when unknown)
   * and {@code version} the library version it was last checked against (-1 when unknown).
   */
  public record Stored(String json, Instant at, String key, String question, long version) {
    public Stored(String json, Instant at) {
      this(json, at, null, null, -1);
    }
  }

  public record Settings(boolean enabled, int ttlHours) {}

  public record Stats(boolean enabled, int ttlHours, long entries, long reuses, long hitsSinceStart, long missesSinceStart,
      long sizeBytes, String location) {}

  public record Source(String id, String title) {}

  /**
   * One saved answer as an administrator sees it. {@code question} is null for answers saved before questions were kept;
   * {@code askedAs} are the other wordings that reuse it.
   */
  public record Entry(String key, String question, String answer, Instant createdAt, int hits, long bytes, java.util.List<Source> sources,
      java.util.List<String> askedAs) {}

  public record EntryPage(long total, java.util.List<Entry> entries) {}

  private final JdbcClient jdbc;
  private final AccessService access;
  private final ObjectMapper mapper;
  private final AtomicLong hits = new AtomicLong();
  private final AtomicLong misses = new AtomicLong();
  private final AtomicInteger writes = new AtomicInteger();
  private RetrievalTuning tuning;
  private volatile Settings settings;
  private volatile long settingsAt;

  public ResponseCache(JdbcClient jdbc, AccessService access, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.access = access;
    this.mapper = mapper;
  }

  @Autowired(required = false)
  void setTuning(RetrievalTuning tuning) {
    this.tuning = tuning;
  }

  public Settings settings() {
    long now = System.currentTimeMillis();
    Settings cached = settings;
    if (cached != null && now - settingsAt < 5_000) return cached;
    try {
      boolean enabled = !"false".equals(setting("cache_enabled").orElse("true"));
      int ttl = setting("cache_ttl_hours").map(Integer::parseInt).orElse(DEFAULT_TTL_HOURS);
      cached = new Settings(enabled, Math.max(0, Math.min(ttl, 720)));
    } catch (RuntimeException e) {
      cached = new Settings(false, DEFAULT_TTL_HOURS);
    }
    settings = cached;
    settingsAt = now;
    return cached;
  }

  public Settings save(Settings value) {
    int ttl = Math.max(0, Math.min(value.ttlHours(), 720));
    put("cache_enabled", Boolean.toString(value.enabled()));
    put("cache_ttl_hours", Integer.toString(ttl));
    settings = null;
    return settings();
  }

  private Optional<String> setting(String key) {
    return jdbc.sql("SELECT value FROM app_settings WHERE key = :k").param("k", key).query(String.class).optional();
  }

  private void put(String key, String value) {
    jdbc.sql("INSERT INTO app_settings(key, value) VALUES (:k, :v) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value")
        .param("k", key).param("v", value).update();
  }

  private static final java.util.Set<String> FILLER = java.util.Set.of("a", "an", "the", "is", "are", "was", "were", "be", "been",
      "do", "does", "did", "of", "to", "in", "on", "for", "at", "by", "please", "pls", "tell", "me", "can", "could", "would",
      "you", "i", "we", "my", "our", "us", "about", "there", "any", "kindly", "give", "show", "explain", "need", "know",
      "want", "like", "just", "so", "and", "or", "it", "its", "that", "this", "with");

  /**
   * The form questions are compared in: case, spacing, punctuation, filler words ("please tell me", "can you"), plurals
   * and simple verb endings are ignored, so light rewordings share an entry. Content words and their order still
   * matter, so "who approves refunds" and "how long do refunds take" never collide.
   */
  static String normalize(String question) {
    String text = Normalizer.normalize(question, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
    java.util.List<String> kept = new java.util.ArrayList<>();
    for (String word : text.split("[^\\p{L}\\p{N}]+")) {
      if (word.isEmpty() || FILLER.contains(word)) continue;
      kept.add(stem(word));
    }
    if (kept.isEmpty()) return text.replaceAll("\\s+", " ").strip();
    return String.join(" ", kept);
  }

  private static String stem(String word) {
    String w = word;
    if (w.length() > 4 && w.endsWith("ies")) w = w.substring(0, w.length() - 3) + "y";
    else if (w.length() > 5 && w.endsWith("ing")) w = w.substring(0, w.length() - 3);
    else if (w.length() > 4 && w.endsWith("ed")) w = w.substring(0, w.length() - 2);
    else if (w.length() > 4 && w.endsWith("es")) w = w.substring(0, w.length() - 2);
    else if (w.length() > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.substring(0, w.length() - 1);
    if (w.length() > 3 && w.endsWith("e")) w = w.substring(0, w.length() - 1);
    return w;
  }

  public record Lookup(String key, String scope) {}

  /**
   * The key for this question and asker plus their scope (the same key material without the question, used to find an
   * earlier answer to a reworded question). Null when caching is off or anything needed is unavailable.
   */
  public Lookup lookup(String kind, KbPrincipal user, String question, String modelId, String tone) {
    try {
      if (!settings().enabled()) return null;
      // Search switches and the synonym list change answers too, so they are part of the key.
      String fingerprint = jdbc.sql("""
              SELECT coalesce(string_agg(key || '=' || value, ',' ORDER BY key), '') FROM app_settings WHERE key LIKE 'retrieval%'""")
              .query(String.class).single()
          + "|" + jdbc.sql("SELECT count(*) || ':' || coalesce(max(created_at)::text, '') FROM search_synonyms").query(String.class).single();
      // A saved answer is re-checked after library changes instead (see the class comment); a search result is not.
      if (!"answer".equals(kind)) fingerprint += "|" + version();
      RetrievalTuning.Settings quality = tuning == null ? RetrievalTuning.Settings.NONE : tuning.settings();
      String scopeMaterial = String.join("\u001f", "v3", kind, String.join(",", new TreeSet<>(access.permittedSources(user))),
          fingerprint, Double.toString(quality.minScore()), Boolean.toString(quality.rerank()));
      String scope = sha(scopeMaterial);
      return new Lookup(sha(scope + "\u001f" + normalize(question)), scope);
    } catch (RuntimeException | NoSuchAlgorithmException e) {
      LOG.warn("Cache key unavailable; doing the real work");
      return null;
    }
  }

  /** The library version, bumped by a trigger on every change to documents (V33) and read in constant time; -1 when unknown. */
  public long version() {
    try {
      return jdbc.sql("SELECT version FROM knowledge_version WHERE id = 1").query(Long.class).optional().orElse(-1L);
    } catch (RuntimeException e) {
      return -1;
    }
  }

  /** A key for this question and asker, or null when caching is off or anything needed for the key is unavailable. */
  public String key(String kind, KbPrincipal user, String question, String modelId, String tone) {
    Lookup lookup = lookup(kind, user, question, modelId, tone);
    return lookup == null ? null : lookup.key();
  }

  private static String sha(String material) throws NoSuchAlgorithmException {
    return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(material.getBytes(StandardCharsets.UTF_8)));
  }

  /** Words that do not change what is being asked ("how many ... days" and "... " mean the same thing here). */
  private static final java.util.Set<String> WEAK = java.util.Set.of("how", "what", "which", "many", "much", "number", "amount", "day");
  /** How close another wording must be to be checked at all; {@link CacheVerifier} decides whether it may be reused. */
  private static final double SIMILAR = 0.5;
  /** At most this many differently worded candidates are verified for one question. */
  static final int CANDIDATES = 3;

  /** The key terms of a question: filler, question words and endings removed, as a sorted set. */
  static java.util.SortedSet<String> terms(String question) {
    java.util.SortedSet<String> terms = new java.util.TreeSet<>();
    for (String word : normalize(question).split(" ")) {
      String w = stem(word);
      while (w.length() > 3 && w.endsWith("e")) w = w.substring(0, w.length() - 1);
      if (!w.isEmpty() && !WEAK.contains(w)) terms.add(w);
    }
    return terms;
  }

  /** 1 when the two questions use the same key terms, falling as they differ; a lone shared word never counts. */
  static double similarity(java.util.Set<String> a, java.util.Set<String> b) {
    if (a.size() < 2 || b.size() < 2) return 0;
    long shared = a.stream().filter(b::contains).count();
    return (double) shared / (a.size() + b.size() - shared);
  }

  /** The company synonym list, so reworded questions using company words match; absent in unit tests. */
  private com.knowledgebridge.quality.SearchLearning learning;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setLearning(com.knowledgebridge.quality.SearchLearning learning) {
    this.learning = learning;
  }

  /**
   * Saved answers to differently worded forms of this question in the same scope, closest first, at most
   * {@link #CANDIDATES}. Each comes with the wording it was saved under, so the caller can verify it before any reuse;
   * reading candidates does not count as a reuse (see {@link #hit}).
   */
  public java.util.List<Stored> similar(String scope, String question) {
    if (scope == null) return java.util.List.of();
    try {
      java.util.SortedSet<String> wanted = terms(question);
      // Company synonyms make "How much PTO…" and "How much annual leave…" the same question.
      java.util.List<java.util.SortedSet<String>> forms = new java.util.ArrayList<>(java.util.List.of(wanted));
      if (learning != null) for (String expanded : learning.expansions(question)) forms.add(terms(expanded));
      record Row(String key, String terms, String question, double score) {}
      var rows = jdbc.sql("""
          SELECT c.key, c.terms, c.question FROM answer_cache c
           WHERE c.scope = :s AND c.kind = 'answer' AND c.expires_at > now()
          UNION ALL
          SELECT a.entry_key, a.terms, a.question FROM answer_cache_alias a JOIN answer_cache c ON c.key = a.entry_key
           WHERE a.scope = :s AND c.expires_at > now()
          LIMIT 600""").param("s", scope)
          .query((rs, i) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), 0)).list();
      java.util.List<Row> scored = new java.util.ArrayList<>();
      for (Row row : rows) {
        if (row.terms() == null || row.question() == null) continue;
        java.util.Set<String> stored = java.util.Set.of(row.terms().split(" "));
        double score = forms.stream().mapToDouble(form -> similarity(form, stored)).max().orElse(0);
        if (score >= SIMILAR) scored.add(new Row(row.key(), row.terms(), row.question(), score));
      }
      scored.sort(java.util.Comparator.comparingDouble(Row::score).reversed());
      java.util.List<Stored> out = new java.util.ArrayList<>();
      java.util.Set<String> seen = new java.util.HashSet<>();
      for (Row row : scored) {
        if (out.size() >= CANDIDATES || !seen.add(row.key())) continue;
        read(row.key()).ifPresent(found -> out.add(new Stored(found.json(), found.at(), found.key(), row.question(), found.version())));
      }
      return out;
    } catch (RuntimeException e) {
      LOG.warn("Similar-question lookup failed; doing the real work");
      return java.util.List.of();
    }
  }

  /** The entry, without counting a reuse. */
  private Optional<Stored> read(String key) {
    return jdbc.sql("""
        SELECT payload::text, created_at, key, question, coalesce(knowledge_version, -1) FROM answer_cache
         WHERE key = :k AND expires_at > now()""").param("k", key)
        .query((rs, i) -> new Stored(rs.getString(1), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4), rs.getLong(5)))
        .optional();
  }

  /** The entry saved under this key or under a wording that is an alias of it; counts as a reuse. */
  public Optional<Stored> get(String key) {
    if (key == null) return Optional.empty();
    try {
      Optional<Stored> found = jdbc.sql("""
          UPDATE answer_cache SET hits = hits + 1, last_hit_at = now()
           WHERE key = coalesce((SELECT entry_key FROM answer_cache_alias WHERE key = :k), :k) AND expires_at > now()
           RETURNING payload::text, created_at, key, question, coalesce(knowledge_version, -1)""")
          .param("k", key)
          .query((rs, i) -> new Stored(rs.getString(1), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4), rs.getLong(5)))
          .optional();
      (found.isPresent() ? hits : misses).incrementAndGet();
      return found;
    } catch (RuntimeException e) {
      misses.incrementAndGet();
      LOG.warn("Cache read failed; doing the real work");
      return Optional.empty();
    }
  }

  /** Counts a reuse of an entry found through {@link #similar}. */
  public void hit(String key) {
    if (key == null) return;
    try {
      jdbc.sql("UPDATE answer_cache SET hits = hits + 1, last_hit_at = now() WHERE key = :k").param("k", key).update();
      hits.incrementAndGet();
      misses.decrementAndGet();
    } catch (RuntimeException e) {
      LOG.warn("Cache reuse could not be counted");
    }
  }

  /**
   * Records {@code question} (saved under {@code key}) as another wording of the entry {@code entryKey}, so the next time it
   * is asked it finds the entry directly. Called only after {@link CacheVerifier} accepted the reuse.
   */
  public void alias(String key, String entryKey, String scope, String question) {
    if (key == null || entryKey == null || scope == null || key.equals(entryKey)) return;
    try {
      jdbc.sql("""
          INSERT INTO answer_cache_alias(key, entry_key, scope, terms, question) VALUES (:k, :e, :s, :t, :q)
          ON CONFLICT (key) DO UPDATE SET entry_key = EXCLUDED.entry_key, scope = EXCLUDED.scope, terms = EXCLUDED.terms,
            question = EXCLUDED.question""")
          .param("k", key).param("e", entryKey).param("s", scope).param("t", String.join(" ", terms(question)))
          .param("q", clip(question)).update();
    } catch (RuntimeException e) {
      LOG.warn("Cache wording could not be recorded");
    }
  }

  /** Marks an entry as checked against the current library after it passed a new search. */
  public void confirm(String key, long version) {
    if (key == null || version < 0) return;
    try {
      jdbc.sql("UPDATE answer_cache SET knowledge_version = :v WHERE key = :k").param("v", version).param("k", key).update();
    } catch (RuntimeException e) {
      LOG.warn("Cache entry could not be confirmed");
    }
  }

  /**
   * True when every item the entry cites still exists, is complete, unlocked, readable by {@code user} and has not changed
   * since the entry was saved. One indexed query.
   */
  public boolean valid(KbPrincipal user, Stored stored, java.util.Collection<String> sourceIds) {
    if (stored == null || sourceIds == null || sourceIds.isEmpty()) return false;
    try {
      java.util.Set<java.util.UUID> ids = new java.util.HashSet<>();
      for (String id : sourceIds) ids.add(java.util.UUID.fromString(id));
      java.util.Set<String> groups = access.permittedSources(user);
      if (groups.isEmpty()) return false;
      long fine = jdbc.sql("""
          SELECT count(*) FROM documents d
           WHERE d.id IN (:ids) AND d.deleted_at IS NULL AND d.status = 'completed' AND NOT d.locked
             AND d.group_id IN (:g) AND d.updated_at <= :at""")
          .param("ids", ids).param("g", groups).param("at", java.sql.Timestamp.from(stored.at())).query(Long.class).single();
      return fine == ids.size();
    } catch (RuntimeException e) {
      LOG.warn("Cache entry could not be checked; doing the real work");
      return false;
    }
  }

  /** Drops an entry (or a wording of one) that could not be read back or no longer holds, so it is not hit again. */
  public void discard(String key) {
    if (key == null) return;
    try {
      jdbc.sql("DELETE FROM answer_cache_alias WHERE key = :k").param("k", key).update();
      jdbc.sql("DELETE FROM answer_cache WHERE key = :k").param("k", key).update();
    } catch (RuntimeException e) {
      LOG.warn("Cache entry could not be removed");
    }
  }

  public void store(String key, String kind, Object value) {
    store(key, kind, value, null, null);
  }

  /**
   * Saves a finished answer or search result. An answer that rests on the same quotes as an entry already saved in this
   * scope, for a question {@link CacheVerifier} judges to be the same, becomes a wording of that entry instead of a copy.
   */
  public void store(String key, String kind, Object value, String scope, String question) {
    if (key == null) return;
    try {
      String json = mapper.writeValueAsString(value);
      String facts = "answer".equals(kind) ? facts(json) : null;
      if (scope != null && question != null && facts != null && joinedExisting(key, scope, question, facts)) return;
      String terms = scope == null || question == null ? null : String.join(" ", terms(question));
      jdbc.sql("DELETE FROM answer_cache_alias WHERE key = :k").param("k", key).update();
      jdbc.sql("""
          INSERT INTO answer_cache(key, kind, payload, expires_at, scope, terms, question, knowledge_version, facts)
          VALUES (:k, :kind, CAST(:p AS jsonb), now() + make_interval(hours => :h), :s, :t, :q, :v, :f)
          ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, kind = EXCLUDED.kind, created_at = now(),
            expires_at = EXCLUDED.expires_at, scope = EXCLUDED.scope, terms = EXCLUDED.terms, question = EXCLUDED.question,
            knowledge_version = EXCLUDED.knowledge_version, facts = EXCLUDED.facts""")
          .param("k", key).param("kind", kind).param("p", json).param("h", settings().ttlHours() == 0 ? ALWAYS_HOURS : settings().ttlHours())
          .param("s", scope).param("t", terms).param("q", clip(question)).param("v", version()).param("f", facts).update();
      if (writes.incrementAndGet() % 50 == 0) prune();
    } catch (Exception e) {
      LOG.warn("Cache write failed; the answer is still returned");
    }
  }

  private static String clip(String question) {
    return question == null ? null : question.strip().substring(0, Math.min(question.strip().length(), 500));
  }

  /** A fingerprint of the quotes an answer rests on (item and quote, order ignored); null when it cites nothing. */
  String facts(String json) {
    try {
      java.util.SortedSet<String> quotes = new java.util.TreeSet<>();
      for (var citation : mapper.readTree(json).path("citations")) {
        String quote = CitationValidator.fold(citation.path("snippet").asText("")).toLowerCase(Locale.ROOT);
        if (!quote.isEmpty()) quotes.add(citation.path("sourceId").asText("") + "\u001f" + quote);
      }
      return quotes.isEmpty() ? null : sha(String.join("\u001e", quotes));
    } catch (Exception e) {
      return null;
    }
  }

  /** True when the answer was recorded as a wording of an existing entry with the same quotes and the same question. */
  private boolean joinedExisting(String key, String scope, String question, String facts) {
    var same = jdbc.sql("""
        SELECT key, question, payload::text FROM answer_cache
         WHERE scope = :s AND facts = :f AND kind = 'answer' AND key <> :k AND expires_at > now() AND question IS NOT NULL
         ORDER BY created_at DESC LIMIT 5""").param("s", scope).param("f", facts).param("k", key)
        .query((rs, i) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).list();
    for (String[] row : same) {
      try {
        QueryController.Result saved = mapper.readValue(row[2], QueryController.Result.class);
        if (CacheVerifier.sameQuestion(question, row[1], saved)) {
          jdbc.sql("DELETE FROM answer_cache WHERE key = :k").param("k", key).update();
          alias(key, row[0], scope, question);
          return true;
        }
      } catch (Exception e) {
        // an unreadable entry is never joined
      }
    }
    return false;
  }

  private void prune() {
    jdbc.sql("DELETE FROM answer_cache WHERE expires_at < now()").update();
    jdbc.sql("""
        DELETE FROM answer_cache WHERE key IN (
          SELECT key FROM answer_cache ORDER BY created_at DESC OFFSET :n)""").param("n", MAX_ENTRIES).update();
  }

  public int clear() {
    return jdbc.sql("DELETE FROM answer_cache").update();
  }

  /** The saved answers, newest first, optionally those whose question or answer contains {@code query}. */
  public EntryPage entries(String query, int page, int size) {
    // Every word typed must appear somewhere in the question, the answer or a cited knowledge title (any order).
    String[] words = (query == null ? "" : query.strip()).isEmpty() ? new String[0] : query.strip().split("\\s+");
    if (words.length > 8) words = java.util.Arrays.copyOf(words, 8);
    String haystack = """
        (coalesce(c.question, '') || ' ' || coalesce(c.payload->>'answer', '') || ' ' ||
          coalesce((SELECT string_agg(a.question, ' ') FROM answer_cache_alias a WHERE a.entry_key = c.key), '') || ' ' ||
          coalesce((SELECT string_agg(d.title, ' ') FROM jsonb_array_elements(coalesce(c.payload->'citations', '[]'::jsonb)) cit
                      JOIN documents d ON d.id::text = cit->>'sourceId'), ''))""";
    StringBuilder where = new StringBuilder("c.kind = 'answer' AND c.expires_at > now()");
    for (int i = 0; i < words.length; i++) where.append(" AND ").append(haystack).append(" ILIKE :w").append(i).append(" ESCAPE '\\'");
    int limit = Math.max(1, Math.min(size, 100));
    var count = jdbc.sql("SELECT count(*) FROM answer_cache c WHERE " + where);
    var list = jdbc.sql("""
        SELECT c.key, c.question, left(c.payload->>'answer', 280) AS answer, c.created_at, c.hits, octet_length(c.payload::text) AS bytes,
               coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('id', cit->>'sourceId', 'title', coalesce(d.title, 'Removed knowledge')))
                           FROM jsonb_array_elements(coalesce(c.payload->'citations', '[]'::jsonb)) cit
                           LEFT JOIN documents d ON d.id::text = cit->>'sourceId'), '[]'::jsonb)::text AS sources,
               coalesce((SELECT jsonb_agg(a.question ORDER BY a.created_at) FROM answer_cache_alias a WHERE a.entry_key = c.key),
                        '[]'::jsonb)::text AS asked_as
          FROM answer_cache c WHERE\s""" + where + " ORDER BY c.created_at DESC LIMIT :n OFFSET :o");
    for (int i = 0; i < words.length; i++) {
      String like = "%" + words[i].replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
      count = count.param("w" + i, like);
      list = list.param("w" + i, like);
    }
    long total = count.query(Long.class).single();
    var rows = list.param("n", limit).param("o", Math.max(0, page) * limit)
        .query((rs, i) -> new Entry(rs.getString("key"), rs.getString("question"), rs.getString("answer"), rs.getTimestamp("created_at").toInstant(),
            rs.getInt("hits"), rs.getLong("bytes"), sources(rs.getString("sources")), wordings(rs.getString("asked_as")))).list();
    return new EntryPage(total, rows);
  }

  private java.util.List<String> wordings(String json) {
    try {
      java.util.List<String> out = new java.util.ArrayList<>();
      for (var node : mapper.readTree(json)) if (!node.asText("").isBlank()) out.add(node.asText());
      return out;
    } catch (Exception e) {
      return java.util.List.of();
    }
  }

  private java.util.List<Source> sources(String json) {
    try {
      java.util.List<Source> out = new java.util.ArrayList<>();
      for (var node : mapper.readTree(json)) out.add(new Source(node.path("id").asText(), node.path("title").asText()));
      return out;
    } catch (Exception e) {
      return java.util.List.of();
    }
  }

  /** Removes one saved answer. Returns false when it was already gone. */
  public boolean remove(String key) {
    int wording = jdbc.sql("DELETE FROM answer_cache_alias WHERE key = :k").param("k", key).update();
    return jdbc.sql("DELETE FROM answer_cache WHERE key = :k").param("k", key).update() + wording > 0;
  }

  /** Removes every saved answer that cites the given knowledge item. */
  public int removeBySource(String documentId) {
    try {
      String match = mapper.writeValueAsString(java.util.List.of(java.util.Map.of("sourceId", documentId)));
      return jdbc.sql("DELETE FROM answer_cache WHERE kind = 'answer' AND payload->'citations' @> CAST(:m AS jsonb)").param("m", match).update();
    } catch (tools.jackson.core.JacksonException e) {
      return 0;
    }
  }

  public Stats stats() {
    Settings current = settings();
    long entries = 0;
    long reuses = 0;
    long size = 0;
    try {
      size = jdbc.sql("SELECT pg_total_relation_size('answer_cache')").query(Long.class).single();
    } catch (RuntimeException e) {
      LOG.warn("Cache size unavailable");
    }
    try {
      var row = jdbc.sql("SELECT count(*), coalesce(sum(hits), 0) FROM answer_cache WHERE expires_at > now()")
          .query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
      entries = row[0];
      reuses = row[1];
    } catch (RuntimeException e) {
      LOG.warn("Cache statistics unavailable");
    }
    return new Stats(current.enabled(), current.ttlHours(), entries, reuses, hits.get(), misses.get(), size, "PostgreSQL table answer_cache (the application database)");
  }
}
