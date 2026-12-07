package com.knowledgebridge.query;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.knowledge.EntityService;
import com.knowledgebridge.knowledge.EntityTag;
import com.knowledgebridge.query.RetrievalService.Hit;
import com.knowledgebridge.web.UnavailableException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Wire shape follows frontend/src/domain/knowledge.ts queryInputSchema / queryResultSchema. */
@RestController
@RequestMapping("/api/query")
public class QueryController {
  public record QueryInput(@NotBlank @Size(max = 2000) String question,
      @NotBlank @Pattern(regexp = "search|synthesis") String mode, String modelId, String tone,
      Boolean entitySearch, String conversationId, List<String> previousQuestions, Boolean fresh, Boolean deep,
      String folderId, List<String> folderIds, List<SourceTag> sources, List<String> entities,
      @Pattern(regexp = "keywords") String match, Boolean regex, Boolean files, List<String> itemIds,
      @Size(max = 6) List<Turn> history, Boolean ocr) {}

  /**
   * One earlier turn of the conversation, for resolving a follow-up: the question, the start of its answer, and the items
   * it cited (ids and titles). Only items the asker can read are ever searched again.
   */
  public record Turn(@Size(max = 2000) String question, @Size(max = 1200) String answer, @Size(max = 12) List<String> sourceIds,
      @Size(max = 12) List<String> titles) {}

  /** A plugin tagged with @ in the chat box, or one of its sources ("teams", "Engineering/General"). */
  public record SourceTag(String provider, String source) {}

  /** Present only while the cache is on: state "saved" (reused; {@code at} is when it was first made) or "new" (just computed). */
  public record Cached(String state, String at) {}

  /**
   * One ranked source. A keyword search also fills {@code path} (its folder), {@code matched} (the words it holds out of
   * {@code terms}), {@code sections} (how many of its sections match) and {@code excerpts} (matched words between
   * {@link KeywordSearch#OPEN} and {@link KeywordSearch#CLOSE}); they are left out otherwise.
   */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record SourceView(String id, String title, String type, String owner, String createdAt, int rank,
      String snippet, String path, List<String> matched, Integer terms, Integer sections, List<String> excerpts) {
    /** A source from the meaning-based search, without the keyword fields. */
    public SourceView(String id, String title, String type, String owner, String createdAt, int rank, String snippet) {
      this(id, title, type, owner, createdAt, rank, snippet, null, null, null, null, null);
    }
  }

  /** A keyword hit as a ranked source; its snippet is the first excerpt without the highlight marks. */
  static SourceView source(KeywordSearch.Hit hit, int rank) {
    var row = hit.row();
    String first = hit.excerpts().isEmpty() ? "" : hit.excerpts().get(0);
    String plain = first.replace(KeywordSearch.OPEN, "").replace(KeywordSearch.CLOSE, "");
    return new SourceView(row.id().toString(), row.title(), row.type(), row.owner(), row.createdAt().toString(), rank,
        plain.length() > 320 ? plain.substring(0, 320) + "…" : plain, hit.path().isEmpty() ? null : hit.path(),
        hit.matched(), hit.terms(), hit.sections(), hit.excerpts());
  }

  /** What the provider reported for every model call behind this response; absent when the response is not from a live request. */
  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Tokens(long input, long output, long total, int calls, boolean reported) {
    static Tokens of(com.knowledgebridge.ai.TokenMeter.Tally tally) {
      return new Tokens(tally.input(), tally.output(), tally.total(), tally.calls(), tally.reported());
    }
  }

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record RequestMeta(String requestId, String modelId, Tokens tokens,
      /** A follow-up as it was understood after resolving it with the conversation; absent for a standalone question. */
      String understoodAs) {
    public RequestMeta(String requestId, String modelId) {
      this(requestId, modelId, null, null);
    }

    public RequestMeta(String requestId, String modelId, Tokens tokens) {
      this(requestId, modelId, tokens, null);
    }
  }

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Citation(String sourceId, String snippet, String locator) {}

  public record Summary(String text, List<String> sourceIds) {}

  public record MatchedEntity(EntityTag entity, List<String> sourceIds) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Result(String kind, String message, String answer, Summary summary, List<Citation> citations,
      List<SourceView> sources, RequestMeta request, List<MatchedEntity> matchedEntities, Cached cached,
      /** Extended thinking only: the steps the answer went through, in order, for the chat's thinking panel. */
      List<String> thinking) {
    public Result(String kind, String message, String answer, Summary summary, List<Citation> citations,
        List<SourceView> sources, RequestMeta request, List<MatchedEntity> matchedEntities, Cached cached) {
      this(kind, message, answer, summary, citations, sources, request, matchedEntities, cached, null);
    }

    public Result(String kind, String message, String answer, Summary summary, List<Citation> citations,
        List<SourceView> sources, RequestMeta request) {
      this(kind, message, answer, summary, citations, sources, request, null, null, null);
    }

    public Result(String kind, String message, String answer, Summary summary, List<Citation> citations,
        List<SourceView> sources, RequestMeta request, List<MatchedEntity> matchedEntities) {
      this(kind, message, answer, summary, citations, sources, request, matchedEntities, null);
    }
  }

  private final RetrievalService retrieval;
  private final AnswerService answers;
  private final UsageRepository usage;
  private final EntityService entities;
  private ResponseCache cache;
  private final tools.jackson.databind.ObjectMapper mapper = new tools.jackson.databind.ObjectMapper();

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setCache(ResponseCache cache) {
    this.cache = cache;
  }

  /** Plain keyword search for the Search mode of the chat box; absent in unit tests. */
  private KeywordSearch keywords;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setKeywords(KeywordSearch keywords) {
    this.keywords = keywords;
  }

  /** Regex and file-filter search; absent in unit tests. */
  private PatternSearch patterns;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setPatterns(PatternSearch patterns) {
    this.patterns = patterns;
  }

  /** Knowledge folders, for questions asked about one folder; absent in unit tests. */
  private com.knowledgebridge.knowledge.FolderService folders;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setFolders(com.knowledgebridge.knowledge.FolderService folders) {
    this.folders = folders;
  }

  public QueryController(RetrievalService retrieval, AnswerService answers, UsageRepository usage, EntityService entities) {
    this.retrieval = retrieval;
    this.answers = answers;
    this.usage = usage;
    this.entities = entities;
  }

  /**
   * Adds entities named in the question and the permitted documents they are tagged on. Matched documents that retrieval
   * did not return are appended as extra sources so every matchedEntities source id is present in sources.
   */
  Result withEntities(KbPrincipal user, String question, Result result) {
    EntityService.Found found = entities.search(user, question);
    if (found.matches().isEmpty()) return result;
    List<SourceView> sources = new ArrayList<>(result.sources());
    java.util.Set<String> present = new java.util.HashSet<>();
    sources.forEach(s -> present.add(s.id()));
    for (EntityService.Match match : found.matches()) {
      for (String id : match.sourceIds()) {
        if (!present.add(id)) continue;
        var row = found.rows().get(id);
        sources.add(new SourceView(id, row.title(), row.type(), row.owner(), row.createdAt().toString(),
            sources.size() + 1, "Listed as " + match.entity().name() + " (" + match.entity().kind() + ")"));
      }
    }
    List<MatchedEntity> matched = found.matches().stream().map(m -> new MatchedEntity(m.entity(), m.sourceIds())).toList();
    return new Result(result.kind(), result.message(), result.answer(), result.summary(), result.citations(), sources,
        result.request(), matched, result.cached(), result.thinking());
  }

  static SourceView source(Hit hit) {
    String snippet = hit.passages().get(0).text().replaceAll("\\s+", " ").strip();
    return new SourceView(hit.document().id().toString(), hit.document().title(), hit.document().type(),
        hit.document().owner(), hit.document().createdAt().toString(), hit.rank(),
        snippet.length() > 320 ? snippet.substring(0, 320) + "…" : snippet);
  }

  @PostMapping
  Result query(@Valid @RequestBody QueryInput input) {
    com.knowledgebridge.ai.TokenMeter.begin();
    try {
      Result result = answerQuery(input);
      return withTokens(result, com.knowledgebridge.ai.TokenMeter.peek());
    } finally {
      com.knowledgebridge.ai.TokenMeter.end();
    }
  }

  private static final java.util.concurrent.ExecutorService STREAMS = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();

  /**
   * The same query as POST /api/query, as server-sent events: {@code stage} (searching, writing, checking, searching
   * wider), {@code sources} as soon as retrieval finishes, then {@code result} (identical to the normal response, after
   * every citation check) or {@code error} with the stable code. The answer text is never streamed before it is verified.
   */
  @PostMapping(value = "/stream", produces = org.springframework.http.MediaType.TEXT_EVENT_STREAM_VALUE)
  org.springframework.web.servlet.mvc.method.annotation.SseEmitter stream(@jakarta.validation.Valid @org.springframework.web.bind.annotation.RequestBody QueryInput input) {
    var emitter = new org.springframework.web.servlet.mvc.method.annotation.SseEmitter(180_000L);
    var context = org.springframework.security.core.context.SecurityContextHolder.getContext();
    STREAMS.submit(() -> {
      org.springframework.security.core.context.SecurityContextHolder.setContext(context);
      com.knowledgebridge.ai.TokenMeter.begin();
      AnswerService.PROGRESS.set(new AnswerService.Progress() {
        @Override public void stage(String name) { send(emitter, "stage", java.util.Map.of("name", name)); }
        @Override public void sources(List<SourceView> sources) { send(emitter, "sources", sources); }
        @Override public void thought(String step) { send(emitter, "thought", java.util.Map.of("text", step)); }
      });
      try {
        Result result = withTokens(answerQuery(input), com.knowledgebridge.ai.TokenMeter.peek());
        send(emitter, "result", result);
        emitter.complete();
      } catch (com.knowledgebridge.budgets.BudgetReached e) {
        send(emitter, "error", java.util.Map.of("code", "group-budget-reached", "group", e.group()));
        emitter.complete();
      } catch (RuntimeException e) {
        String code = e instanceof UnavailableException ? "unavailable" : e instanceof IllegalArgumentException ? "validation" : "internal";
        send(emitter, "error", java.util.Map.of("code", code));
        emitter.complete();
      } finally {
        AnswerService.PROGRESS.remove();
        com.knowledgebridge.ai.TokenMeter.end();
        org.springframework.security.core.context.SecurityContextHolder.clearContext();
      }
    });
    return emitter;
  }

  private void send(org.springframework.web.servlet.mvc.method.annotation.SseEmitter emitter, String event, Object data) {
    try {
      emitter.send(org.springframework.web.servlet.mvc.method.annotation.SseEmitter.event().name(event).data(data,
          org.springframework.http.MediaType.APPLICATION_JSON));
    } catch (java.io.IOException | IllegalStateException e) {
      // the browser went away; the answer still finishes and is recorded
    }
  }

  private static Result withTokens(Result result, com.knowledgebridge.ai.TokenMeter.Tally tally) {
    RequestMeta meta = result.request();
    RequestMeta next = new RequestMeta(meta == null ? UUID.randomUUID().toString() : meta.requestId(), meta == null ? null : meta.modelId(),
        Tokens.of(tally), meta == null ? null : meta.understoodAs());
    return new Result(result.kind(), result.message(), result.answer(), result.summary(), result.citations(), result.sources(), next,
        result.matchedEntities(), result.cached(), result.thinking());
  }

  /** At most this many folders and plugin sources may be tagged in one question. */
  static final int MAX_TAGS = 20;

  /**
   * Limits the request to the tagged knowledge folders (with their subfolders) and plugin sources while it runs. Unknown
   * folders, malformed providers and more than {@link #MAX_TAGS} tags are rejected. Without tags the whole knowledge
   * base is searched.
   */
  private Result answerQuery(QueryInput input) {
    SearchScope scope = scope(input);
    RetrievalService.EntityHints hints = hints(input);
    PatternSearch.Query pattern = PatternSearch.parse(input.question().strip(), Boolean.TRUE.equals(input.regex()),
        Boolean.TRUE.equals(input.files()), !Boolean.FALSE.equals(input.ocr()));
    if (pattern.empty()) pattern = null;
    if (scope == null && hints == null && pattern == null) return answerAll(input);
    RetrievalService.SCOPE.set(scope);
    RetrievalService.HINTS.set(hints);
    RetrievalService.PATTERN.set(pattern);
    try {
      return answerAll(input);
    } finally {
      RetrievalService.SCOPE.remove();
      RetrievalService.HINTS.remove();
      RetrievalService.PATTERN.remove();
    }
  }

  /** The # entity tags: at most {@link #MAX_TAGS} names of up to 120 characters; none means no hints. */
  private RetrievalService.EntityHints hints(QueryInput input) {
    if (input.entities() == null || input.entities().isEmpty()) return null;
    if (input.entities().size() > MAX_TAGS) throw new IllegalArgumentException("entities");
    List<String> names = new ArrayList<>();
    for (String name : input.entities()) {
      String clean = name == null ? "" : name.strip();
      if (clean.isEmpty() || clean.length() > 120) throw new IllegalArgumentException("entities");
      if (!names.contains(clean)) names.add(clean);
    }
    return new RetrievalService.EntityHints(List.copyOf(names),
        folders == null ? java.util.Set.of() : java.util.Set.copyOf(folders.taggedWith(names)));
  }

  private SearchScope scope(QueryInput input) {
    List<String> raw = new ArrayList<>();
    if (input.folderId() != null && !input.folderId().isBlank()) raw.add(input.folderId());
    if (input.folderIds() != null) raw.addAll(input.folderIds());
    List<SourceTag> tags = input.sources() == null ? List.of() : input.sources();
    List<String> itemRaw = input.itemIds() == null ? List.of() : input.itemIds();
    if (raw.isEmpty() && tags.isEmpty() && itemRaw.isEmpty()) return null;
    if (raw.size() + tags.size() + itemRaw.size() > MAX_TAGS) throw new IllegalArgumentException("tags");
    // Single items only narrow the search; the reader's access rules still decide what each one may see.
    java.util.Set<java.util.UUID> itemSet = new java.util.HashSet<>();
    for (String id : itemRaw) {
      try {
        itemSet.add(java.util.UUID.fromString(id));
      } catch (IllegalArgumentException e) {
        throw new IllegalArgumentException("itemId");
      }
    }
    java.util.Set<java.util.UUID> folderSet = new java.util.HashSet<>();
    for (String id : raw) {
      java.util.UUID folder;
      try {
        folder = java.util.UUID.fromString(id);
      } catch (IllegalArgumentException e) {
        throw new IllegalArgumentException("folderId");
      }
      if (folders == null || folders.find(folder).isEmpty()) throw new IllegalArgumentException("folderId");
      folderSet.addAll(folders.subtree(folder));
    }
    List<SearchScope.Source> sourceList = new ArrayList<>();
    for (SourceTag tag : tags) {
      if (tag == null || tag.provider() == null || !tag.provider().matches("[a-z][a-z0-9-]{1,39}")) throw new IllegalArgumentException("provider");
      String source = tag.source() == null || tag.source().isBlank() ? null : tag.source().strip();
      if (source != null && source.length() > 300) throw new IllegalArgumentException("source");
      sourceList.add(new SearchScope.Source(tag.provider(), source));
    }
    return new SearchScope(itemSet, folderSet, sourceList);
  }

  private Result answerAll(QueryInput input) {
    KbPrincipal user = CurrentUser.require();
    String question = input.question().strip();
    String requestId = UUID.randomUUID().toString();
    long started = System.currentTimeMillis();
    try {
      if (input.mode().equals("synthesis")) {
        AnswerService.Outcome outcome = answers.answer(user, question, requestId, input.modelId(), input.tone(), Boolean.TRUE.equals(input.fresh()),
            input.previousQuestions(), Boolean.TRUE.equals(input.deep()), input.history());
        if (outcome.result().cached() != null && "saved".equals(outcome.result().cached().state())) {
          usage.record(user.id(), "synthesis", outcome.model() == null ? null : outcome.model().id().toString(), 0, 0,
              System.currentTimeMillis() - started, "cache-hit");
        } else {
          var tally = com.knowledgebridge.ai.TokenMeter.peek();
          // The provider's own total is kept only when one call made the answer: with several calls the parts are not separable here.
          int providerTotal = tally.calls() == 1 ? (int) Math.min(tally.total(), Integer.MAX_VALUE) : 0;
          usage.recordCall(user.id(), "synthesis", outcome.model(), outcome.promptTokens(), outcome.completionTokens(),
              outcome.cachedTokens(), providerTotal, System.currentTimeMillis() - started, outcome.result().kind(), outcome.cost());
        }
        return "reply".equals(outcome.result().kind()) || Boolean.FALSE.equals(input.entitySearch()) || RetrievalService.narrowed()
            ? outcome.result()
            : withEntities(user, question, outcome.result());
      }
      PatternSearch.Query pattern = RetrievalService.PATTERN.get();
      if (pattern != null && pattern.regex() != null && patterns != null) {
        // Straight from the database: the sections that match the pattern, every match marked.
        List<SourceView> found = new ArrayList<>();
        for (KeywordSearch.Hit hit : patterns.search(user, pattern, RetrievalService.SCOPE.get())) found.add(source(hit, found.size() + 1));
        usage.record(user.id(), "search", null, 0, 0, System.currentTimeMillis() - started, "pattern");
        return new Result("search", null, null, null, null, found, new RequestMeta(requestId, null), null, null);
      }
      if ("keywords".equals(input.match()) && keywords != null) {
        // Straight from the database on every request: keyword matches must reflect the latest edits, so no cache.
        RetrievalService.EntityHints hints = RetrievalService.HINTS.get();
        String words = pattern == null ? question : pattern.rest();
        List<KeywordSearch.Hit> hits = keywords.search(user, words, RetrievalService.SCOPE.get(),
            hints == null ? List.of() : hints.names());
        if (pattern != null) hits = hits.stream().filter(hit -> pattern.accepts(hit.row())).toList();
        List<SourceView> found = new ArrayList<>();
        for (KeywordSearch.Hit hit : hits) found.add(source(hit, found.size() + 1));
        usage.record(user.id(), "search", null, 0, 0, System.currentTimeMillis() - started, "keywords");
        return new Result("search", null, null, null, null, found, new RequestMeta(requestId, null), null, null);
      }
      String cacheKey = cache == null || RetrievalService.narrowed() ? null : cache.key("search", user, question, "", "");
      List<SourceView> sources = null;
      Cached cached = null;
      if (cacheKey != null && !Boolean.TRUE.equals(input.fresh())) {
        var stored = cache.get(cacheKey);
        if (stored.isPresent()) {
          try {
            sources = mapper.readValue(stored.get().json(), new tools.jackson.core.type.TypeReference<List<SourceView>>() {});
            cached = new Cached("saved", stored.get().at().toString());
          } catch (RuntimeException e) {
            sources = null;
            cache.discard(cacheKey);
          }
        }
      }
      if (sources == null) {
        sources = retrieval.search(user, question).stream().map(QueryController::source).toList();
        if (cacheKey != null && !sources.isEmpty()) cache.store(cacheKey, "search", sources);
        if (cacheKey != null) cached = new Cached("new", null);
      }
      usage.record(user.id(), "search", null, 0, 0, System.currentTimeMillis() - started, cached != null && "saved".equals(cached.state()) ? "cache-hit" : "search");
      Result result = new Result("search", null, null, null, null, sources, new RequestMeta(requestId, null), null, cached);
      return Boolean.FALSE.equals(input.entitySearch()) || RetrievalService.narrowed() ? result
          : withEntities(user, question, result);
    } catch (UnavailableException e) {
      usage.record(user.id(), input.mode(), null, 0, 0, System.currentTimeMillis() - started, "unavailable");
      throw e;
    }
  }
}
