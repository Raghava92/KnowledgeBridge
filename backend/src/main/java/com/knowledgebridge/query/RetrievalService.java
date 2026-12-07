package com.knowledgebridge.query;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.SearchIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.knowledge.KnowledgeRepository.Row;
import com.knowledgebridge.quality.RetrievalTuning;
import com.knowledgebridge.quality.RetrievalTuning.Settings;
import com.knowledgebridge.web.UnavailableException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * Permission is applied before ranking: only the caller's permitted GBrain sources are queried, one call per
 * source, then merged by reciprocal rank fusion. Every hit is rechecked against the database so a document
 * deleted or moved since indexing never surfaces.
 */
@Service
public class RetrievalService {
  static final int RRF_K = 60;
  /**
   * The keyword and entity lists support GBrain's ranking rather than compete with it: at full weight they pushed a
   * weaker item to first place (live evaluation 2026-11-17: recall@1 0.872 to 0.819); at 0.5 a41 left the top five.
   */
  static final double SUPPORT_WEIGHT = 0.7;
  static final int PER_SOURCE = 20;
  static final int MAX_DOCUMENTS = 8;
  static final int PASSAGES_PER_DOCUMENT = 3;
  static final int WIDE_PER_SOURCE = 40;
  static final int WIDE_PASSAGES_PER_DOCUMENT = 6;

  public record Hit(int rank, Row document, List<Passage> passages) {}

  private final AccessService access;
  private final SearchIndex index;
  private final KnowledgeRepository repository;

  /** Search-quality settings and the reranker; absent in unit tests, where search is unfiltered and unreranked. */
  private RetrievalTuning tuning;

  public RetrievalService(AccessService access, SearchIndex index, KnowledgeRepository repository) {
    this.access = access;
    this.index = index;
    this.repository = repository;
  }

  @Autowired(required = false)
  void setTuning(RetrievalTuning tuning) {
    this.tuning = tuning;
  }

  /** Puts a newer version of an item above its older version; absent in unit tests. */
  private VersionPreference versions;

  @Autowired(required = false)
  void setVersions(VersionPreference versions) {
    this.versions = versions;
  }

  /**
   * The folders one request may draw evidence from (a folder and its subfolders). The caller sets it for the length of
   * the request; unset means the whole knowledge base.
   */
  public static final ThreadLocal<SearchScope> SCOPE = new ThreadLocal<>();

  /**
   * People, projects and teams tagged with # in the question: supporting metadata, not a filter. Their names join the
   * entity-mention list, and the folders tagged with them add one more ranked list, so items about them rank first
   * while the rest of the knowledge base is still searched.
   */
  public record EntityHints(List<String> names, java.util.Set<java.util.UUID> folders) {}

  /** The # entity tags of the running request; unset means none. */
  public static final ThreadLocal<EntityHints> HINTS = new ThreadLocal<>();

  /**
   * The running request's exact pattern and file filters, from the Exact pattern and Inside files options or from re:,
   * type:, name: and modified: in the question; unset means none. Pattern matches form one fully weighted ranked list in
   * the fusion, and items outside the filters are never returned.
   */
  public static final ThreadLocal<PatternSearch.Query> PATTERN = new ThreadLocal<>();

  /** True while the running request is limited by @ tags, steered by # tags or patterns, so shared caches must not answer it. */
  public static boolean narrowed() {
    return SCOPE.get() != null || HINTS.get() != null || PATTERN.get() != null;
  }

  /** Exact pattern search over the section pages; absent in unit tests. */
  private PatternSearch patterns;

  @Autowired(required = false)
  void setPatterns(PatternSearch patterns) {
    this.patterns = patterns;
  }

  /** Knowledge folders, for the folder scope and for folders a question names; absent in unit tests. */
  private com.knowledgebridge.knowledge.FolderService folders;

  @Autowired(required = false)
  void setFolders(com.knowledgebridge.knowledge.FolderService folders) {
    this.folders = folders;
  }

  public List<Hit> search(KbPrincipal user, String question) {
    return search(user, question, tuning == null ? Settings.NONE : tuning.settings());
  }

  /** Searches with explicit settings, so an evaluation can try values without changing what users get. */
  public List<Hit> search(KbPrincipal user, String question, Settings settings) {
    return search(user, question, settings, PER_SOURCE, PASSAGES_PER_DOCUMENT);
  }

  /**
   * A second, wider look used only when the first evidence did not let the model answer: more candidates per source and
   * more passages per document, so a fact in a later part of a document is not missed because of where it sat in the ranking.
   */
  public List<Hit> searchWide(KbPrincipal user, String question) {
    return search(user, question, tuning == null ? Settings.NONE : tuning.settings(), WIDE_PER_SOURCE, WIDE_PASSAGES_PER_DOCUMENT);
  }

  /**
   * Searches with the question and its rewordings together: every query runs in every readable group and all rankings are
   * fused by reciprocal rank fusion, so a passage found by several wordings rises. The original question counts double.
   */
  public List<Hit> searchMany(KbPrincipal user, String question, List<String> rewordings) {
    List<String> queries = new ArrayList<>(List.of(question, question));
    rewordings.stream().filter(q -> q != null && !q.isBlank() && !q.equalsIgnoreCase(question)).limit(4).forEach(queries::add);
    if (learning != null) queries.addAll(learning.expansions(question));
    return search(user, queries, tuning == null ? Settings.NONE : tuning.settings(), PER_SOURCE, PASSAGES_PER_DOCUMENT);
  }

  /**
   * Extended thinking: the question and its rewordings, each read deeper (more candidates per source and more passages
   * per item), fused as in {@link #searchMany}.
   */
  public List<Hit> searchManyWide(KbPrincipal user, String question, List<String> rewordings) {
    List<String> queries = new ArrayList<>(List.of(question, question));
    rewordings.stream().filter(q -> q != null && !q.isBlank() && !q.equalsIgnoreCase(question)).limit(6).forEach(queries::add);
    if (learning != null) queries.addAll(learning.expansions(question));
    return search(user, queries, tuning == null ? Settings.NONE : tuning.settings(), WIDE_PER_SOURCE, WIDE_PASSAGES_PER_DOCUMENT);
  }

  private List<Hit> search(KbPrincipal user, String question, Settings settings, int perSource, int passagesPerDocument) {
    List<String> queries = new ArrayList<>(List.of(question));
    // The company's own words: "PTO" is also searched as "annual leave" (Search quality > Synonyms).
    if (learning != null) queries.addAll(learning.expansions(question));
    return search(user, queries, settings, perSource, passagesPerDocument);
  }

  /** The sparse keyword index over stored sections; absent in unit tests. */
  private SparseIndex sparse;

  @Autowired(required = false)
  void setSparse(SparseIndex sparse) {
    this.sparse = sparse;
  }

  /** Sections that mention tagged entities; absent in unit tests. */
  private EntityLinks entityLinks;

  @Autowired(required = false)
  void setEntityLinks(EntityLinks entityLinks) {
    this.entityLinks = entityLinks;
  }

  /** The local cross-encoder reranker; absent in unit tests. */
  private LocalReranker reranker;

  @Autowired(required = false)
  void setReranker(LocalReranker reranker) {
    this.reranker = reranker;
  }

  /** The company synonym list; absent in unit tests. */
  private com.knowledgebridge.quality.SearchLearning learning;

  @Autowired(required = false)
  void setLearning(com.knowledgebridge.quality.SearchLearning learning) {
    this.learning = learning;
  }

  /** At most this many index queries run at the same time for one search (each group times each wording). */
  static final int PARALLEL_QUERIES = 8;
  private static final java.util.concurrent.Semaphore SLOTS = new java.util.concurrent.Semaphore(32);

  /**
   * Runs every distinct (group, wording) index query at once on virtual threads, at most PARALLEL_QUERIES per search and
   * 32 across all searches, so a person in many groups or a reworded question waits for the slowest query, not the sum.
   * Any failure fails the search the same way a single failed query always did.
   */
  private Map<String, List<Passage>> queryAll(java.util.Set<String> groups, List<String> queries, int perSource) {
    Map<String, List<Passage>> out = new java.util.concurrent.ConcurrentHashMap<>();
    List<String[]> work = new ArrayList<>();
    for (String group : groups) for (String query : new java.util.LinkedHashSet<>(queries)) work.add(new String[] {group, query});
    if (work.size() == 1) {
      out.put(work.get(0)[0] + "\u0000" + work.get(0)[1], one(work.get(0)[0], work.get(0)[1], perSource));
      return out;
    }
    java.util.concurrent.Semaphore mine = new java.util.concurrent.Semaphore(PARALLEL_QUERIES);
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      List<java.util.concurrent.Future<?>> futures = new ArrayList<>();
      for (String[] task : work) {
        futures.add(executor.submit(() -> {
          mine.acquireUninterruptibly();
          SLOTS.acquireUninterruptibly();
          try {
            out.put(task[0] + "\u0000" + task[1], one(task[0], task[1], perSource));
          } finally {
            SLOTS.release();
            mine.release();
          }
          return null;
        }));
      }
      for (var future : futures) {
        try {
          future.get();
        } catch (java.util.concurrent.ExecutionException e) {
          if (e.getCause() instanceof RuntimeException runtime) throw runtime;
          throw new UnavailableException("GBrain query failed", e.getCause());
        } catch (InterruptedException e) {
          Thread.currentThread().interrupt();
          throw new UnavailableException("search interrupted", e);
        }
      }
    }
    return out;
  }

  /**
   * One index query. A search only reads, so a connection GBrain dropped before answering ("unreachable") is tried once
   * more; live evaluation 2026-11-29 lost a whole run to one such dropped connection. Any other failure is not retried.
   */
  private List<Passage> one(String group, String query, int perSource) {
    try {
      return index.query(group, query, perSource);
    } catch (GbrainException first) {
      if (!"unreachable".equals(first.code())) throw new UnavailableException("GBrain query failed: " + first.code(), first);
      try {
        return index.query(group, query, perSource);
      } catch (GbrainException e) {
        throw new UnavailableException("GBrain query failed: " + e.code(), e);
      }
    }
  }

  private List<Hit> search(KbPrincipal user, List<String> raw, Settings settings, int perSource, int passagesPerDocument) {
    PatternSearch.Query pattern = PATTERN.get();
    // The words left after re:, type:, name: and modified: are what the meaning and keyword searches look for.
    List<String> queries = pattern == null ? raw
        : raw.stream().map(query -> query.equals(raw.get(0)) ? pattern.rest() : query).filter(query -> !query.isBlank()).toList();
    String question = queries.isEmpty() ? "" : queries.get(0);
    // "Summarize X" or "what is this about": the subject's words drive keyword search, and more of each item is read.
    boolean overview = QuestionIntent.overview(question);
    String keywords = overview ? QuestionIntent.topic(question) : question;
    QueryFilters filters = QueryFilters.parse(question, java.time.LocalDate.now(java.time.ZoneOffset.UTC));
    Map<Passage, Double> fused = new LinkedHashMap<>();
    // Document order uses the weighted fusion; inside a document every list counts fully, so an exact-keyword section
    // a supporting list found is not cut by the per-document passage limit (it held the answer in a21, a31, a44).
    Map<Passage, Double> within = new java.util.HashMap<>();
    Map<String, Passage> representative = new java.util.HashMap<>();
    java.util.Set<String> groups = access.permittedSources(user);
    // A scoped request keeps only part of each ranking, so it reads deeper into it and keeps more of each item.
    SearchScope scope = SCOPE.get();
    int depth = scope == null ? perSource : Math.max(perSource, WIDE_PER_SOURCE);
    int perItem = scope == null && !overview ? passagesPerDocument : Math.max(passagesPerDocument, WIDE_PASSAGES_PER_DOCUMENT);
    Map<String, List<Passage>> seen = queries.isEmpty() ? Map.of() : queryAll(groups, queries, depth);
    for (String group : groups) for (String query : queries) {
      List<Passage> ranked = seen.getOrDefault(group + "\u0000" + query, List.of());
      // A relevance cut-off: passages GBrain scored below it never become evidence (0 = off).
      if (settings.minScore() > 0) ranked = ranked.stream().filter(p -> p.score() >= settings.minScore()).toList();
      for (int i = 0; i < ranked.size(); i++) {
        // The same chunk found by another wording counts again, under its first-seen copy.
        Passage passage = ranked.get(i);
        Passage first = representative.computeIfAbsent(passage.slug() + "#" + passage.chunkId(), k -> passage);
        fused.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
        within.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
      }
    }
    if (sparse != null) {
      // The second, independent retriever: exact keywords and codes over the stored section pages.
      // Inside a scope it runs on the scope's items only: every section there is a candidate, so a small folder or
      // one channel is read completely, and its matches count fully.
      double weight = scope == null ? SUPPORT_WEIGHT : 1.0;
      Map<String, List<Passage>> matches = keywords.isBlank() ? Map.of()
          : scope == null ? sparse.search(keywords, groups) : sparse.search(keywords, groups, scope);
      for (List<Passage> ranked : matches.values()) {
        for (int i = 0; i < ranked.size(); i++) {
          Passage passage = ranked.get(i);
          Passage first = representative.computeIfAbsent(passage.slug() + "#sparse", k -> passage);
          fused.merge(first, weight / (RRF_K + i + 1), Double::sum);
          within.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
        }
      }
      if (scope != null) {
        // The tagged items themselves, opening sections first: "what is this about?" shares no word with them, and then
        // the searches above find nothing inside the scope. For an overview they are the main evidence; otherwise they
        // only make sure the tagged items are never missing.
        double lead = overview ? 1.0 : SUPPORT_WEIGHT * 0.5;
        for (List<Passage> ranked : sparse.leading(groups, scope).values()) {
          for (int i = 0; i < ranked.size(); i++) {
            Passage passage = ranked.get(i);
            Passage first = representative.computeIfAbsent(passage.slug() + "#sparse", k -> passage);
            fused.merge(first, lead / (RRF_K + i + 1), Double::sum);
            within.merge(first, (overview ? 1.0 : 0.5) / (RRF_K + i + 1), Double::sum);
          }
        }
      }
    }
    if (pattern != null && pattern.regex() != null && patterns != null) {
      // Exact pattern matches are strong evidence: they count fully, like the original question's own ranking.
      for (List<Passage> ranked : patterns.passages(pattern, groups, scope).values()) {
        for (int i = 0; i < ranked.size(); i++) {
          Passage passage = ranked.get(i);
          Passage first = representative.computeIfAbsent(passage.slug() + "#pattern", k -> passage);
          fused.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
          within.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
        }
      }
    }
    EntityHints hints = HINTS.get();
    List<Map<String, List<Passage>>> tagged = new ArrayList<>();
    if (hints != null && sparse != null) {
      // Items tagged with a # entity, on the item or on a folder above it (both are in the item's indexed text) ...
      tagged.add(sparse.search(hints.names().stream().map(name -> "\"" + name.replace("\"", " ") + "\"")
          .collect(java.util.stream.Collectors.joining(" OR ")), groups));
      // ... and the question's keywords searched inside the tagged folders only.
      if (!hints.folders().isEmpty()) tagged.add(sparse.search(question, groups, new SearchScope(hints.folders(), List.of())));
    }
    for (Map<String, List<Passage>> list : tagged) for (List<Passage> ranked : list.values()) {
      for (int i = 0; i < ranked.size(); i++) {
        Passage passage = ranked.get(i);
        Passage first = representative.computeIfAbsent(passage.slug() + "#tagged", k -> passage);
        fused.merge(first, SUPPORT_WEIGHT / (RRF_K + i + 1), Double::sum);
        within.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
      }
    }
    if (entityLinks != null) {
      // Sections that mention a person, project or team the question names or tags: one more ranked list in the fusion.
      String named = hints == null ? question : question + " " + String.join(" ; ", hints.names());
      for (List<Passage> ranked : entityLinks.passages(named, groups).values()) {
        for (int i = 0; i < ranked.size(); i++) {
          Passage passage = ranked.get(i);
          Passage first = representative.computeIfAbsent(passage.slug() + "#entity", k -> passage);
          fused.merge(first, SUPPORT_WEIGHT / (RRF_K + i + 1), Double::sum);
          within.merge(first, 1.0 / (RRF_K + i + 1), Double::sum);
        }
      }
    }
    List<Passage> ordered = fused.entrySet().stream()
        .sorted(Map.Entry.<Passage, Double>comparingByValue().reversed()
            .thenComparing(Comparator.comparingDouble((Map.Entry<Passage, Double> e) -> e.getKey().score()).reversed()))
        .map(Map.Entry::getKey).toList();

    Map<String, List<Passage>> byDocument = new LinkedHashMap<>();
    for (Passage passage : ordered) byDocument.computeIfAbsent(passage.documentId(), k -> new ArrayList<>()).add(passage);

    Map<java.util.UUID, SearchScope.Placement> placed = scope == null || folders == null ? Map.of()
        : folders.placements(documentIds(byDocument.keySet()));
    List<Hit> hits = new ArrayList<>();
    for (Map.Entry<String, List<Passage>> entry : byDocument.entrySet()) {
      // With filters from the question, look further down the ranking so a filtered type is not cut off early.
      if (hits.size() >= (filters.empty() ? MAX_DOCUMENTS : MAX_DOCUMENTS * 5)) break;
      if (scope != null && !inScope(entry.getKey(), placed, scope)) continue;
      Row row = verified(user, entry.getKey());
      if (row == null) continue;
      if (pattern != null && !pattern.accepts(row)) continue;
      List<Passage> own = entry.getValue().stream().filter(p -> p.group().equals(row.groupId()))
          .sorted(Comparator.comparingDouble((Passage p) -> within.getOrDefault(p, 0.0)).reversed())
          .limit(perItem).toList();
      if (!own.isEmpty()) hits.add(new Hit(hits.size() + 1, row, own));
    }
    if (!filters.empty()) {
      List<Hit> filtered = filters.apply(hits);
      hits = new ArrayList<>(filtered.subList(0, Math.min(MAX_DOCUMENTS, filtered.size())));
    }
    // Local cross-encoder: reads question and passage together, so the best evidence is first before expansion and
    // version order are applied. Keeps the index order while the reranker is off or starting.
    if (reranker != null) hits = reranker.rerank(question, hits);
    hits = folderFirst(question, hits);
    hits = withNextSections(hits, perItem);
    if (versions != null && hits.size() > 1) {
      List<Hit> preferred = versions.prefer(hits, Hit::document);
      hits = new ArrayList<>();
      for (Hit hit : preferred) hits.add(new Hit(hits.size() + 1, hit.document(), hit.passages()));
    }
    if (settings.rerank() && tuning != null && hits.size() > 1) {
      List<Hit> reordered = tuning.rerank(user.id(), question, hits);
      List<Hit> numbered = new ArrayList<>();
      for (Hit hit : reordered) numbered.add(new Hit(numbered.size() + 1, hit.document(), hit.passages()));
      return numbered;
    }
    return hits;
  }

  /** How many of the best hits may pull in the section that follows their match. */
  static final int EXPAND_HITS = 2;
  private static final int TAIL_CHARS = 60;

  /** Reads one stored section page: (item, section number) to its page text, or null when there is none. */
  @FunctionalInterface
  interface SectionPages {
    String page(UUID documentId, int ord);
  }

  private List<Hit> withNextSections(List<Hit> hits, int passagesPerDocument) {
    if (jdbc == null) return hits;
    return withNextSections(hits, passagesPerDocument, (id, ord) -> jdbc.sql(
        "SELECT page FROM document_sections WHERE document_id = :d AND ord = :o").param("d", id).param("o", ord)
        .query(String.class).optional().orElse(null));
  }

  /**
   * For the best hits: when the matched passage is the end of its section, the next section of the same item is added,
   * because an answer often continues across a heading or a page break. Each step is one primary-key read of a stored
   * section (document_sections), so the cost does not grow with the size of the item. Never more than the per-document
   * passage limit; items indexed as one page have no next section.
   */
  static List<Hit> withNextSections(List<Hit> hits, int passagesPerDocument, SectionPages store) {
    List<Hit> out = new ArrayList<>(hits);
    for (int h = 0; h < Math.min(EXPAND_HITS, out.size()); h++) {
      Hit hit = out.get(h);
      if (hit.passages().isEmpty() || hit.passages().size() >= passagesPerDocument) continue;
      Passage match = hit.passages().get(0);
      int s = match.section();
      String current = store.page(hit.document().id(), s);
      if (current == null) continue;
      String body = current.strip();
      String tail = body.substring(Math.max(0, body.length() - TAIL_CHARS));
      if (!match.text().strip().endsWith(tail)) continue;
      String next = store.page(hit.document().id(), s + 1);
      String nextSlug = GbrainIndex.slug(GbrainIndex.sectionId(hit.document().id().toString(), s + 1));
      if (next == null || hit.passages().stream().anyMatch(p -> p.slug().equals(nextSlug))) continue;
      List<Passage> passages = new ArrayList<>(hit.passages());
      passages.add(new Passage(match.group(), nextSlug, -1, next, match.score() * 0.9));
      out.set(h, new Hit(hit.rank(), hit.document(), passages));
    }
    return out;
  }

  /** Stored section pages for the next-section step; absent in unit tests. */
  private org.springframework.jdbc.core.simple.JdbcClient jdbc;

  @Autowired(required = false)
  void setJdbc(org.springframework.jdbc.core.simple.JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static List<java.util.UUID> documentIds(java.util.Collection<String> raw) {
    List<java.util.UUID> out = new ArrayList<>();
    for (String id : raw) {
      try {
        out.add(java.util.UUID.fromString(id));
      } catch (IllegalArgumentException e) {
        // not an item id: never in a folder
      }
    }
    return out;
  }

  private static boolean inScope(String documentId, Map<java.util.UUID, SearchScope.Placement> placed, SearchScope scope) {
    try {
      return scope.contains(placed.get(java.util.UUID.fromString(documentId)));
    } catch (IllegalArgumentException e) {
      return false;
    }
  }

  /**
   * A question that names a folder ("the onboarding folder", "Finance") puts the items filed there first, keeping every
   * other result after them; a question that names none is unchanged.
   */
  private List<Hit> folderFirst(String question, List<Hit> hits) {
    if (folders == null || hits.size() < 2) return hits;
    java.util.Set<java.util.UUID> named = folders.mentionedIn(question);
    if (named.isEmpty()) return hits;
    Map<java.util.UUID, java.util.UUID> placed = folders.folderOf(hits.stream().map(hit -> hit.document().id()).toList());
    List<Hit> first = new ArrayList<>();
    List<Hit> rest = new ArrayList<>();
    for (Hit hit : hits) (named.contains(placed.get(hit.document().id())) ? first : rest).add(hit);
    if (first.isEmpty()) return hits;
    first.addAll(rest);
    List<Hit> numbered = new ArrayList<>();
    for (Hit hit : first) numbered.add(new Hit(numbered.size() + 1, hit.document(), hit.passages()));
    return numbered;
  }

  private Row verified(KbPrincipal user, String documentId) {
    UUID id;
    try {
      id = UUID.fromString(documentId);
    } catch (IllegalArgumentException e) {
      return null;
    }
    Row row = repository.find(id).orElse(null);
    if (row == null || row.locked() || !"completed".equals(row.status()) || !access.canRead(user, row.groupId())) return null;
    return row;
  }
}
