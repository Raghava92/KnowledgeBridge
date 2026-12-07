package com.knowledgebridge.query;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Exact patterns and file filters, our own light take on regex and "find a file by what's inside it" search:
 * <ul>
 *   <li>{@code re:"INV-\d{6}"} always finds sections whose text matches, case-insensitively, using a trigram index when
 *   the database has one. With the Regex switch on, a part of the question written as a pattern (such as
 *   {@code INV-\d{6}} or {@code [A-Z]{3}-\d+}) is used the same way; plain questions are left as they are;</li>
 *   <li>{@code type:pdf}, {@code ext:xlsx}, {@code name:handbook} and {@code modified:30d} narrow results to files of a
 *   kind, a name, or a recent date, in Search and AI answers alike;</li>
 *   <li>the OCR switch (on unless turned off) includes pictures and screenshots, whose text was read by OCR;</li>
 *   <li>{@code files} (API only) keeps only items made from uploaded or synced files.</li>
 * </ul>
 * Patterns are checked first: at most 200 characters, valid syntax, and no back-references, look-arounds or nested
 * repeats (the shapes that can take exponential time). Each search has a two-second limit and returns at most 40 sections.
 */
@Service
public class PatternSearch {
  /** What a question asks for beyond its words. {@code regex} may be null; empty sets and nulls mean "no filter". */
  public record Query(String regex, Set<String> types, String name, Integer days, boolean filesOnly, boolean ocr, String rest) {
    /** No pattern and no filter. */
    public boolean empty() {
      return regex == null && types.isEmpty() && name == null && days == null && !filesOnly && ocr;
    }

    /** True when an item passes the type, name, date, "files only" and OCR filters (the pattern is checked in SQL). */
    public boolean accepts(KnowledgeRepository.Row row) {
      if (!types.isEmpty() && !types.contains(row.type())) return false;
      if (filesOnly && "note".equals(row.type())) return false;
      if (!ocr && "image".equals(row.type())) return false;
      if (name != null) {
        String haystack = (row.title() + " " + (row.fileName() == null ? "" : row.fileName())).toLowerCase(Locale.ROOT);
        if (!haystack.contains(name)) return false;
      }
      return days == null || row.createdAt() == null || row.createdAt().isAfter(Instant.now().minus(days, ChronoUnit.DAYS));
    }
  }

  static final int MAX_PATTERN = 200;
  static final int MAX_SECTIONS = 40;
  private static final Logger log = LoggerFactory.getLogger(PatternSearch.class);
  private static final Pattern RE = Pattern.compile("(?i)\\b(?:re|regex):(?:\"((?:[^\"\\\\]|\\\\.)+)\"|/((?:[^/\\\\]|\\\\.)+)/)");
  private static final Pattern TYPE = Pattern.compile("(?i)\\b(?:type|ext):([a-z0-9,]+)");
  private static final Pattern NAME = Pattern.compile("(?i)\\bname:(?:\"([^\"]{1,80})\"|(\\S{1,80}))");
  private static final Pattern MODIFIED = Pattern.compile("(?i)\\b(?:modified|added|new):(\\d{1,4})d\\b");
  private static final Map<String, String> EXTENSIONS = Map.ofEntries(
      Map.entry("pdf", "pdf"), Map.entry("docx", "docx"), Map.entry("doc", "docx"), Map.entry("word", "docx"),
      Map.entry("xlsx", "xlsx"), Map.entry("excel", "xlsx"), Map.entry("sheet", "xlsx"), Map.entry("csv", "csv"),
      Map.entry("pptx", "pptx"), Map.entry("slides", "pptx"), Map.entry("md", "md"), Map.entry("txt", "text"),
      Map.entry("text", "text"), Map.entry("json", "json"), Map.entry("note", "note"), Map.entry("png", "image"),
      Map.entry("jpg", "image"), Map.entry("jpeg", "image"), Map.entry("image", "image"), Map.entry("picture", "image"),
      Map.entry("screenshot", "image"), Map.entry("webp", "image"), Map.entry("vtt", "vtt"), Map.entry("srt", "srt"),
      Map.entry("audio", "audio"), Map.entry("video", "video"));

  private final JdbcClient jdbc;
  private final AccessService access;
  private final KnowledgeRepository repository;
  private final TransactionTemplate transactions;

  /** Plain wiring. */
  public PatternSearch(JdbcClient jdbc, AccessService access, KnowledgeRepository repository, TransactionTemplate transactions) {
    this.jdbc = jdbc;
    this.access = access;
    this.repository = repository;
    this.transactions = transactions;
  }

  /** A word written as a pattern: a class such as \d or [A-Z], a counted repeat such as {6}, .* or .+, an anchor or a choice. */
  private static final Pattern PATTERN_WORD = Pattern.compile(
      "\\\\[dDwWsSb]|\\[[^\\]\\s]+\\]|\\{\\d+(,\\d*)?\\}|\\.[*+]|^\\^|[^\\\\]\\$$|\\w\\|\\w");
  /** A question of one word is read as a pattern as soon as it uses any of these. */
  private static final Pattern PATTERN_SIGN = Pattern.compile("[\\\\\\[\\](){}^$|]|\\.[*+]");

  /**
   * Reads {@code re:}, {@code type:}/{@code ext:}, {@code name:} and {@code modified:} from the question and removes them.
   * With {@code findPatterns} (the Regex switch) and no {@code re:}, a question that is one pattern-like word is the
   * pattern (an invalid one is refused), and in a longer question the first valid pattern-like word is. Throws
   * IllegalArgumentException("regex") for a pattern that is invalid or could run too long.
   */
  public static Query parse(String question, boolean findPatterns, boolean filesOnly, boolean ocr) {
    String rest = question;
    String regex = null;
    Matcher re = RE.matcher(rest);
    if (re.find()) {
      regex = re.group(1) != null ? re.group(1).replace("\\\"", "\"") : re.group(2).replace("\\/", "/");
      rest = rest.substring(0, re.start()) + " " + rest.substring(re.end());
    }
    Set<String> types = new LinkedHashSet<>();
    Matcher type = TYPE.matcher(rest);
    while (type.find()) {
      for (String part : type.group(1).toLowerCase(Locale.ROOT).split(",")) {
        String mapped = EXTENSIONS.get(part);
        if (mapped != null) types.add(mapped);
      }
    }
    rest = TYPE.matcher(rest).replaceAll(" ");
    String name = null;
    Matcher named = NAME.matcher(rest);
    if (named.find()) name = (named.group(1) != null ? named.group(1) : named.group(2)).toLowerCase(Locale.ROOT);
    rest = NAME.matcher(rest).replaceAll(" ");
    Integer days = null;
    Matcher modified = MODIFIED.matcher(rest);
    if (modified.find()) days = Math.max(1, Integer.parseInt(modified.group(1)));
    rest = MODIFIED.matcher(rest).replaceAll(" ").replaceAll("\\s+", " ").strip();
    if (regex == null && findPatterns && !rest.isEmpty()) {
      String[] words = rest.split(" ");
      if (words.length == 1 && PATTERN_SIGN.matcher(rest).find()) {
        regex = rest;
        rest = "";
      } else {
        for (String word : words) {
          String candidate = word.replaceAll("(?<!\\\\)[?.!,;:]+$", "");
          if (!PATTERN_WORD.matcher(candidate).find() || !valid(candidate)) continue;
          regex = candidate;
          rest = rest.replace(word, " ").replaceAll("\\s+", " ").strip();
          break;
        }
      }
    }
    if (regex != null) check(regex);
    return new Query(regex, Set.copyOf(types), name, days, filesOnly, ocr, rest);
  }

  private static boolean valid(String regex) {
    try {
      check(regex);
      return true;
    } catch (IllegalArgumentException e) {
      return false;
    }
  }

  /** Throws IllegalArgumentException("regex") unless the pattern is short, valid and cannot backtrack exponentially. */
  static void check(String regex) {
    if (regex.isBlank() || regex.length() > MAX_PATTERN) throw new IllegalArgumentException("regex");
    if (regex.matches("(?s).*\\\\[1-9].*") || regex.contains("(?=") || regex.contains("(?!") || regex.contains("(?<=")
        || regex.contains("(?<!")) {
      throw new IllegalArgumentException("regex");
    }
    // A repeated group that itself repeats, such as (a+)+ or (\w*)*, is the classic catastrophic shape.
    if (regex.matches("(?s).*\\([^()]*[+*][^()]*\\)\\s*[+*{].*")) throw new IllegalArgumentException("regex");
    try {
      Pattern.compile(regex);
    } catch (PatternSyntaxException e) {
      throw new IllegalArgumentException("regex");
    }
  }

  /**
   * Sections matching the pattern in the given groups (and, when set, inside the scope), as retrieval passages ranked by
   * how often they match. Empty when there is no pattern, or when the two-second limit runs out.
   */
  public Map<String, List<Passage>> passages(Query query, Collection<String> groups, SearchScope scope) {
    Map<String, List<Passage>> out = new LinkedHashMap<>();
    for (Section section : sections(query, groups, scope)) {
      String slug = GbrainIndex.slug(GbrainIndex.sectionId(section.document().toString(), section.ord()));
      out.computeIfAbsent(section.group(), k -> new ArrayList<>()).add(new Passage(section.group(), slug, -3, section.page(), 1.0));
    }
    return out;
  }

  /**
   * Search mode: the items whose sections match the pattern (and the filters), each with up to two excerpts that mark
   * every match, best first (most matching sections). People see only what they may read.
   */
  public List<KeywordSearch.Hit> search(KbPrincipal user, Query query, SearchScope scope) {
    Set<String> groups = access.permittedSources(user);
    Map<UUID, List<String>> excerpts = new LinkedHashMap<>();
    Map<UUID, Integer> counts = new LinkedHashMap<>();
    Pattern pattern = Pattern.compile(query.regex(), Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    for (Section section : sections(query, groups, scope)) {
      counts.merge(section.document(), 1, Integer::sum);
      List<String> own = excerpts.computeIfAbsent(section.document(), k -> new ArrayList<>());
      if (own.size() < 2) own.add(excerpt(pattern, section.page()));
    }
    List<KeywordSearch.Hit> hits = new ArrayList<>();
    for (Map.Entry<UUID, List<String>> entry : excerpts.entrySet()) {
      var row = repository.find(entry.getKey()).orElse(null);
      if (row == null || row.locked() || !query.accepts(row) || !access.canRead(user, row.groupId())) continue;
      hits.add(new KeywordSearch.Hit(row, "", List.of(query.regex()), 1, counts.get(entry.getKey()), entry.getValue()));
    }
    hits.sort(java.util.Comparator.comparingInt((KeywordSearch.Hit hit) -> -hit.sections()));
    return hits;
  }

  /** About 200 characters around the first match, with every match in it marked like keyword excerpts. */
  static String excerpt(Pattern pattern, String page) {
    String text = page.replaceAll("(?m)^#+\\s*", "").replaceAll("\\s+", " ").strip();
    Matcher first = pattern.matcher(text);
    int at = first.find() ? first.start() : 0;
    int from = Math.max(0, at - 80);
    int to = Math.min(text.length(), at + 120);
    String window = text.substring(from, to);
    String marked = pattern.matcher(window).replaceAll(match -> Matcher.quoteReplacement(
        match.group().isEmpty() ? "" : KeywordSearch.OPEN + match.group() + KeywordSearch.CLOSE));
    return (from > 0 ? "… " : "") + marked + (to < text.length() ? " …" : "");
  }

  private record Section(String group, UUID document, int ord, String page) {}

  private List<Section> sections(Query query, Collection<String> groups, SearchScope scope) {
    if (query.regex() == null || groups.isEmpty()) return List.of();
    SearchScope.Sql limit = scope == null || scope.isEmpty() ? null : scope.sql();
    StringBuilder where = new StringBuilder("s.page ~* :re AND d.group_id IN (:g) AND d.deleted_at IS NULL"
        + " AND d.status = 'completed' AND NOT d.locked");
    if (!query.types().isEmpty()) where.append(" AND d.type IN (:types)");
    if (query.filesOnly()) where.append(" AND d.type <> 'note'");
    if (!query.ocr()) where.append(" AND d.type <> 'image'");
    if (query.days() != null) where.append(" AND d.created_at > now() - make_interval(days => :days)");
    if (limit != null) where.append(" AND ").append(limit.condition());
    try {
      return transactions.execute(status -> {
        jdbc.sql("SET LOCAL statement_timeout = '2s'").update();
        var statement = jdbc.sql("SELECT d.group_id, s.document_id, s.ord, s.page FROM document_sections s"
            + " JOIN documents d ON d.id = s.document_id WHERE " + where + " ORDER BY d.created_at DESC, s.ord LIMIT :max")
            .param("re", query.regex()).param("g", groups).param("max", MAX_SECTIONS);
        if (!query.types().isEmpty()) statement = statement.param("types", query.types());
        if (query.days() != null) statement = statement.param("days", query.days());
        if (limit != null) for (Object[] param : limit.params()) statement = statement.param((String) param[0], param[1]);
        return statement.query((rs, i) -> new Section(rs.getString(1), rs.getObject(2, UUID.class), rs.getInt(3), rs.getString(4)))
            .list();
      });
    } catch (org.springframework.dao.DataAccessException e) {
      // A pattern Postgres cannot run, or one that ran past the limit: no matches rather than a slow or failed request.
      log.info("Pattern search stopped: {}", e.getClass().getSimpleName());
      return List.of();
    }
  }
}
