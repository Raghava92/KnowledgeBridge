package com.knowledgebridge.query;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.Cost;
import com.knowledgebridge.ai.LlmClient.Completion;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.query.QueryController.RequestMeta;
import com.knowledgebridge.query.QueryController.Result;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Replies to conversation (greetings, thanks, "who are you", "what can you do", "what's new?") instead of searching the
 * knowledge base. The reply is written by the chosen model from real facts about this workspace and this person: their name,
 * how much knowledge they can read, and what was recently added or updated there. It follows a fixed Markdown layout and is
 * worded differently each time. It never states company facts: those come only from cited answers. When the model cannot
 * be reached, a varied built-in reply with the same layout is used.
 */
@Component
public class ConversationReplies {
  private static final Logger LOG = LoggerFactory.getLogger(ConversationReplies.class);
  private static final int RECENT_DAYS = 30;
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MMM d", Locale.ENGLISH);

  static final String SYSTEM = """
      You are KnowledgeBridge, a company's private knowledge assistant. The person sent a conversational message, not a
      question about company knowledge. Reply warmly and professionally, in their language, using only the FACTS.

      Content rules:
      - Never state or guess any company fact, policy, number or name that is not in the FACTS. Company answers come only
        from a question they ask, answered from the knowledge base with citations.
      - Use the knowledge counts exactly as given. Never say the knowledge base is empty unless FACTS say it holds 0 items.
        If FACTS say the size is unknown, do not mention its size at all.
      - List recent changes only from FACTS, with their exact titles. Never invent a change.

      Layout (Markdown; blank line between parts; no headings with #; section titles in **bold** on their own line):
      - GREETING, WELLBEING or REMARK: one greeting line with their first name; then **How I can help** with three bullets;
        then, if FACTS list recent changes, **What's new in the knowledge base** with up to four bullets; then one short
        closing line with an example question.
      - IDENTITY or CAPABILITIES: one line saying who you are; then **What I can do** with five to seven bullets, each
        "**Feature**: what it does" in one line; then **What's new in the knowledge base** if FACTS list changes (up to three
        bullets); then one closing line.
      - UPDATES: one line introducing the changes; then **Recently added** and **Recently updated** sections (skip an empty
        one), each bullet "**Title**, in Folder · Date"; if FACTS list no changes, say plainly that nothing changed in the last
        30 days; then one line offering to summarise any of them.
      - THANKS or ACKNOWLEDGEMENT: one or two sentences, no sections.
      - FAREWELL: one or two friendly sentences, no sections.
      Bullets start with "- ". Keep every bullet to one line. Vary the wording of sentences every time; follow the style note.
      Reply with JSON {"reply": "..."}.""";

  static final Map<String, Object> SCHEMA = Map.of("type", "object", "additionalProperties", false,
      "required", List.of("reply"), "properties", Map.of("reply", Map.of("type", "string")));

  private static final List<String> STYLES = List.of(
      "Warm and brief; lead with their name.",
      "Crisp and practical; the closing line is an example question about their own folders.",
      "Friendly and confident; the opening line mentions the time of day only if it fits the greeting they used.",
      "Plain and helpful; the closing line invites them to tag a folder with @.",
      "Energetic but professional; the closing line suggests trying Deep think on a hard question.",
      "Calm and clear; the closing line offers to summarise something new.");

  private static String everyone() {
    return String.join("\n", USER_HELP_FOR_MODEL);
  }

  private static String admin() {
    return String.join("\n", ADMIN_HELP_FOR_MODEL);
  }

  /** One recently added or updated item the person can read. */
  record Change(String title, String folder, boolean added, OffsetDateTime at) {
    String line() {
      return "**" + title + "**" + (folder == null ? "" : ", in " + folder) + " · " + DAY.format(at);
    }
  }

  /**
   * What this person can read; {@code items} is -1 when the count could not be read. {@code attention} lists, for an
   * administrator only, what needs them: items that failed or are still processing, open requests, plugins in trouble.
   */
  record Workspace(int items, int folders, List<String> names, List<Change> changes, List<String> newFolders, List<String> attention) {
    Workspace(int items, int folders, List<String> names, List<Change> changes, List<String> newFolders) {
      this(items, folders, names, changes, newFolders, List.of());
    }

    static Workspace unknown() {
      return new Workspace(-1, 0, List.of(), List.of(), List.of(), List.of());
    }
  }

  /** Kinds answered at once from facts, without a model call: there is nothing in them for a model to explain. */
  private static final java.util.Set<MessageIntent.Kind> SIMPLE = java.util.EnumSet.of(MessageIntent.Kind.GREETING,
      MessageIntent.Kind.THANKS, MessageIntent.Kind.FAREWELL, MessageIntent.Kind.ACKNOWLEDGEMENT, MessageIntent.Kind.WELLBEING,
      MessageIntent.Kind.REMARK);

  private static final List<String> GUIDE_OPENERS = List.of("Here's how:", "Sure, here are the steps:", "Here's the quickest way:",
      "Follow these steps:");

  /** Step-by-step help for using the app, from {@link ProductGuide}; instant, no model call, always matching the app. */
  public AnswerService.Outcome guide(KbPrincipal user, ModelService.Selected selected, ProductGuide.Topic topic, String requestId) {
    RequestMeta meta = new RequestMeta(requestId, selected.id().toString());
    boolean allowed = !topic.adminOnly() || user.isAdmin();
    String text = (allowed ? pick(GUIDE_OPENERS) + "\n\n" : "") + ProductGuide.answer(topic, user.isAdmin());
    return new AnswerService.Outcome(reply(text, meta), 0, 0, selected, null, 0);
  }

  private final LlmRouter router;
  private final ObjectMapper mapper;
  private final JdbcClient jdbc;

  /** Plain wiring. */
  public ConversationReplies(LlmRouter router, ObjectMapper mapper, JdbcClient jdbc) {
    this.router = router;
    this.mapper = mapper;
    this.jdbc = jdbc;
  }

  /** A conversational reply to {@code message}, written for {@code user}; never fails (a built-in reply is the fallback). */
  public AnswerService.Outcome reply(KbPrincipal user, ModelService.Selected selected, String message,
      MessageIntent.Reading reading, String requestId) {
    RequestMeta meta = new RequestMeta(requestId, selected.id().toString());
    String first = firstName(user.name());
    Workspace workspace = workspace(user);
    // Greetings, thanks and goodbyes are answered at once from real facts; a model is used only to introduce the
    // assistant, list what it can do, or summarise what changed.
    if (SIMPLE.containsAll(reading.kinds())) {
      return new AnswerService.Outcome(reply(builtIn(reading, first, workspace, user.isAdmin()), meta), 0, 0, selected, null, 0);
    }
    String prompt = facts(user, first, workspace, reading) + "\n\nTheir message: " + message
        + "\n\nStyle note: " + STYLES.get(ThreadLocalRandom.current().nextInt(STYLES.size()));
    try {
      Completion done = router.complete(selected.target(), SYSTEM, prompt, SCHEMA);
      String text = mapper.readTree(done.content()).path("reply").asText("").strip();
      if (text.length() >= 2) {
        return new AnswerService.Outcome(reply(tidy(text), meta), done.promptTokens(), done.completionTokens(), selected,
            Cost.of(selected.pricing(), done), done.cachedTokens());
      }
    } catch (RuntimeException e) {
      LOG.debug("Conversational reply fell back to the built-in text: {}", e.getClass().getSimpleName());
    }
    return new AnswerService.Outcome(reply(builtIn(reading, first, workspace, user.isAdmin()), meta), 0, 0, selected, null, 0);
  }

  static Result reply(String text, RequestMeta meta) {
    return new Result("reply", null, text, null, null, List.of(), meta);
  }

  static String facts(KbPrincipal user, String first, Workspace workspace, MessageIntent.Reading reading) {
    StringBuilder out = new StringBuilder("FACTS\n");
    out.append("Person: ").append(first.isEmpty() ? "name unknown" : first).append(user.isAdmin() ? " (administrator)" : "").append('\n');
    if (workspace.items() < 0) {
      out.append("Knowledge size: unknown (do not mention it)\n");
    } else {
      out.append("Knowledge they can read: ").append(workspace.items()).append(" item(s) in ").append(workspace.folders())
          .append(" folder(s)").append(workspace.items() > 0 ? " (the knowledge base is NOT empty)" : " (empty)").append('\n');
      if (!workspace.names().isEmpty()) out.append("Some folders: ").append(String.join(", ", workspace.names())).append('\n');
    }
    List<Change> added = workspace.changes().stream().filter(Change::added).toList();
    List<Change> updated = workspace.changes().stream().filter(change -> !change.added()).toList();
    out.append("Recent changes in the last ").append(RECENT_DAYS).append(" days")
        .append(workspace.changes().isEmpty() ? ": none\n" : ":\n");
    if (!added.isEmpty()) out.append("Recently added:\n").append(bullets(added)).append('\n');
    if (!updated.isEmpty()) out.append("Recently updated:\n").append(bullets(updated)).append('\n');
    if (!workspace.newFolders().isEmpty()) out.append("New folders: ").append(String.join(", ", workspace.newFolders())).append('\n');
    if (user.isAdmin() && !workspace.attention().isEmpty()) {
      out.append("Needs the administrator's attention:\n").append(String.join("\n", workspace.attention().stream().map(a -> "- " + a).toList()))
          .append('\n');
    }
    if (!user.isAdmin()) out.append("This person is NOT an administrator: never describe administration features.\n");
    out.append("Message kind: ").append(reading.kinds().toString().toLowerCase(Locale.ROOT)).append('\n');
    out.append("Capabilities:\n").append(everyone()).append(user.isAdmin() ? "\n" + admin() : "");
    return out.toString();
  }

  private static String bullets(List<Change> changes) {
    return String.join("\n", changes.stream().map(change -> "- " + change.line()).toList());
  }

  Workspace workspace(KbPrincipal user) {
    // Leading space: the text blocks below end in "AND", and a text block drops the space before its closing quotes.
    String readable = user.isAdmin() ? " TRUE"
        : " (d.group_id = 'kb-all' OR d.group_id IN (SELECT group_id FROM group_members WHERE user_id = :u))";
    try {
      int items = jdbc.sql("SELECT count(*) FROM documents d WHERE d.deleted_at IS NULL AND " + readable)
          .param("u", user.id()).query(Integer.class).single();
      int folders = jdbc.sql("SELECT count(DISTINCT d.folder_id) FROM documents d WHERE d.deleted_at IS NULL"
          + " AND d.folder_id IS NOT NULL AND " + readable).param("u", user.id()).query(Integer.class).single();
      List<String> names = jdbc.sql("""
          SELECT f.name FROM knowledge_folders f WHERE f.parent_id IS NULL AND EXISTS (SELECT 1 FROM documents d
           WHERE d.deleted_at IS NULL AND d.folder_id = f.id AND """ + readable + ") ORDER BY lower(f.name) LIMIT 6")
          .param("u", user.id()).query(String.class).list();
      List<Change> changes = jdbc.sql("""
          SELECT d.title, f.name AS folder, d.created_at, d.updated_at, d.revision FROM documents d
            LEFT JOIN knowledge_folders f ON f.id = d.folder_id
           WHERE d.deleted_at IS NULL AND d.status = 'completed' AND d.updated_at > now() - make_interval(days => :days) AND """
          + readable + " ORDER BY d.updated_at DESC LIMIT 8")
          .param("u", user.id()).param("days", RECENT_DAYS)
          .query((rs, i) -> {
            OffsetDateTime created = rs.getObject("created_at", OffsetDateTime.class);
            OffsetDateTime updated = rs.getObject("updated_at", OffsetDateTime.class);
            boolean added = rs.getInt("revision") <= 1 || created.isAfter(updated.minusHours(1));
            return new Change(rs.getString("title"), rs.getString("folder"), added, added ? created : updated);
          }).list();
      List<String> newFolders = jdbc.sql("""
          SELECT f.name FROM knowledge_folders f WHERE f.created_at > now() - make_interval(days => :days) AND EXISTS (
            SELECT 1 FROM documents d WHERE d.deleted_at IS NULL AND d.folder_id = f.id AND """ + readable
          + ") ORDER BY f.created_at DESC LIMIT 4").param("u", user.id()).param("days", RECENT_DAYS).query(String.class).list();
      return new Workspace(items, folders, names, changes, newFolders, user.isAdmin() ? attention() : List.of());
    } catch (RuntimeException e) {
      LOG.warn("Could not read the workspace summary for a conversational reply: {}",
          org.springframework.core.NestedExceptionUtils.getMostSpecificCause(e).getMessage());
      return Workspace.unknown();
    }
  }

  /** For an administrator: items that failed or are still processing, open knowledge requests and plugins in trouble. */
  private List<String> attention() {
    List<String> out = new ArrayList<>();
    try {
      int failed = jdbc.sql("SELECT count(*) FROM documents WHERE deleted_at IS NULL AND status = 'failed'").query(Integer.class).single();
      int processing = jdbc.sql("SELECT count(*) FROM documents WHERE deleted_at IS NULL AND status IN ('pending', 'processing')")
          .query(Integer.class).single();
      int requests = jdbc.sql("SELECT count(*) FROM knowledge_requests WHERE status <> 'resolved'").query(Integer.class).single();
      int plugins = jdbc.sql("SELECT count(*) FROM integrations WHERE enabled AND sync_status = 'error'").query(Integer.class).single();
      if (failed > 0) out.add("**" + failed + "** item" + (failed == 1 ? "" : "s") + " failed to process: open **Knowledge** and filter by status");
      if (processing > 0) out.add("**" + processing + "** item" + (processing == 1 ? " is" : "s are") + " still processing");
      if (requests > 0) out.add("**" + requests + "** open knowledge request" + (requests == 1 ? "" : "s") + " in **Collections › Requests**");
      if (plugins > 0) out.add("**" + plugins + "** plugin" + (plugins == 1 ? " needs" : "s need") + " attention in **Plugins**");
    } catch (RuntimeException e) {
      LOG.debug("Administrator summary unavailable: {}", e.getClass().getSimpleName());
    }
    return out;
  }

  /** Blank lines before bullet lists and section titles, so the chat renders the layout the prompt asked for. */
  static String tidy(String text) {
    String out = text.replace("\r\n", "\n").replaceAll("(?m)^\\s*[*•]\\s+", "- ").replaceAll("(?m)^#+\\s*(.+)$", "**$1**");
    out = out.replaceAll("([^\\n])\\n(\\*\\*[^*\\n]+\\*\\*)\\s*\\n", "$1\n\n$2\n");
    out = out.replaceAll("(?m)^((?!- )(?!\\*\\*[^*\\n]+\\*\\*\\s*$)[^\\n]+)\\n(- )", "$1\n\n$2");
    return out.replaceAll("\\n{3,}", "\n\n").strip();
  }

  static String firstName(String name) {
    if (name == null || name.isBlank() || name.contains("@")) return "";
    String first = name.strip().split("\\s+")[0];
    return first.length() > 40 ? "" : first;
  }

  private static <T> T pick(List<T> options) {
    return options.get(ThreadLocalRandom.current().nextInt(options.size()));
  }

  /** A varied reply without a model, in the same layout as the model's. */
  static String builtIn(MessageIntent.Reading reading, String first, Workspace workspace, boolean admin) {
    String name = first.isEmpty() ? "" : ", " + first;
    var kinds = reading.kinds();
    if (kinds.contains(MessageIntent.Kind.FAREWELL)) {
      return pick(List.of("Goodbye" + name + ". Come back any time you need something from the knowledge base.",
          "Take care" + name + ". Your chats are saved here when you return.",
          "See you soon" + name + ". I'll be here whenever you have a question."));
    }
    if ((kinds.contains(MessageIntent.Kind.THANKS) || kinds.contains(MessageIntent.Kind.ACKNOWLEDGEMENT)) && kinds.size() == 1) {
      return pick(List.of("You're welcome" + name + ". Anything else you'd like to look up?",
          "Glad that helped" + name + ". Ask a follow-up any time.",
          "Happy to help" + name + ". What else can I find for you?"));
    }
    List<String> parts = new ArrayList<>();
    if (kinds.contains(MessageIntent.Kind.UPDATES)) {
      parts.add(workspace.changes().isEmpty() ? "Nothing in the knowledge base you can read changed in the last " + RECENT_DAYS + " days."
          : pick(List.of("Here is what changed in the knowledge base recently" + name + ".", "Here's the latest in the knowledge base" + name + ".")));
      section(parts, "Recently added", workspace.changes().stream().filter(Change::added).map(Change::line).toList(), 6);
      section(parts, "Recently updated", workspace.changes().stream().filter(change -> !change.added()).map(Change::line).toList(), 6);
      if (!workspace.changes().isEmpty()) parts.add("Ask me to summarise any of these.");
      return String.join("\n\n", parts);
    }
    boolean intro = kinds.contains(MessageIntent.Kind.IDENTITY) || kinds.contains(MessageIntent.Kind.CAPABILITIES);
    parts.add(intro ? pick(List.of("I'm **KnowledgeBridge**, your company's knowledge assistant.",
            "I'm **KnowledgeBridge**: I answer questions from your company's own documents, with sources."))
        : pick(List.of("Hi" + name + ", good to see you.", "Hello" + name + ", welcome back.", "Hey" + name + ", how can I help today?")));
    List<String> help = new ArrayList<>(admin ? ADMIN_HELP : USER_HELP);
    if (!intro) Collections.shuffle(help, ThreadLocalRandom.current());
    if (admin) section(parts, "Needs your attention", workspace.attention(), 4);
    section(parts, intro ? "What I can do" : "How I can help", intro ? help : help.subList(0, 3), 7);
    section(parts, "What's new in the knowledge base", workspace.changes().stream().map(Change::line).toList(), intro ? 3 : 4);
    parts.add(admin
        ? pick(List.of("Ask me anything, or ask how to do something, such as *how do I add knowledge?*",
            "Need a hand with setup? Try *how do I add a plugin?*", "What would you like to do first?"))
        : pick(List.of("What would you like to know?", "Ask your first question whenever you're ready.",
            "Try asking about one of your folders, or *how do I set a reminder?*")));
    return String.join("\n\n", parts);
  }

  static final List<String> USER_HELP_FOR_MODEL = List.of("- Cited answers from the company knowledge base, down to the section, page or timestamp",
      "- @ tags to keep a question inside a folder, a file or a plugin", "- Deep think, Inside files and Exact pattern query settings",
      "- Recordings transcribed and searchable", "- Follow-ups in the same chat", "- Notebook, reminders and requests to a teammate",
      "- Connecting their own app accounts in Plugins", "- Step-by-step help: they can ask 'how do I ...?' about any feature they can use");
  static final List<String> ADMIN_HELP_FOR_MODEL = List.of("- Administration: add knowledge (files, folders, recordings, cloud)",
      "- People, groups, allowed domains and single sign-on (Access)", "- AI models with parameters, prices and the default model",
      "- Plugins over API or MCP", "- Search quality settings and analytics", "- Step-by-step help: 'how do I add knowledge?' and similar");

  /** What a person can do, for their help lists; never administration. */
  static final List<String> USER_HELP = List.of(
      "**Cited answers**: every claim links to the exact section, page or timestamp",
      "**@ tags**: keep a question inside a folder, a file or a plugin",
      "**Deep think**: breaks hard questions into parts and checks each claim",
      "**Exact pattern** and **Inside files**: find exact codes, words or patterns in documents",
      "**Recordings**: search meetings and videos by what was said",
      "**Notebook and reminders**: save answers, write notes and get reminded",
      "**Your apps**: connect your own accounts in Plugins and ask with them");

  /** What an administrator can do, for their help lists. */
  static final List<String> ADMIN_HELP = List.of(
      "**Add knowledge**: files, whole folders, recordings and cloud sources, from Knowledge",
      "**People and access**: add people, groups, allowed domains and single sign-on, from Access",
      "**AI models**: add a model in one step, tune it and set the default",
      "**Plugins**: connect an API or MCP server so its content and tools reach the chat",
      "**Search quality**: section indexing, reranking and the minimum score, in Knowledge › Index & search",
      "**Analytics**: tokens, cost and activity for every model and person",
      "**Step-by-step help**: ask *how do I …?* about any of these");

  private static void section(List<String> parts, String title, List<String> lines, int limit) {
    if (lines.isEmpty()) return;
    parts.add("**" + title + "**\n" + String.join("\n", lines.stream().limit(limit).map(line -> "- " + line).toList()));
  }
}
