package com.knowledgebridge.knowledge;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.web.NotFoundException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Everything the app keeps about one person, and the way to remove it.
 *
 * <p>Export is a readable report in sections: the profile and sign-in setup, groups, chats (questions and answers),
 * notes, saved answers and prompts, reminders, notifications, the knowledge they added, requests, reviews and reports,
 * devices, monthly usage and the actions recorded under their name. Password hashes, authenticator and passkey
 * secrets, tokens, phone numbers and recovery addresses are never included (only whether they are set).
 *
 * <p>Erase deletes the person's chats, notes, bookmarks, prompts, reminders, notifications and devices, and detaches
 * the usage and report rows that company accounting needs. The account itself and the company's knowledge stay;
 * deleting the account is the separate admin action.
 */
@Service
public class PersonalData {
  /** table, owner column: fixed names only, never taken from a request. */
  private static final String[][] OWNED = {
      {"chats", "user_id"}, {"library_items", "user_id"}, {"reminders", "user_id"}, {"notifications", "user_id"},
      {"user_sessions", "user_id"}};
  private static final int LIMIT = 5000;

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final AuditService audit;

  /** Works directly on the person's rows in PostgreSQL; the audit entry for an erase is written in the same transaction. */
  public PersonalData(JdbcClient jdbc, ObjectMapper mapper, AuditService audit) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.audit = audit;
  }

  /** The person's e-mail address, used as the confirmation word; throws NotFoundException when there is no such person. */
  public String email(long userId) {
    return jdbc.sql("SELECT username FROM users WHERE id = :u").param("u", userId).query(String.class).optional()
        .orElseThrow(NotFoundException::new);
  }

  /** The rows of a fixed query (its only parameter is :u, the person) as a JSON array; dates come out as ISO 8601. */
  private ArrayNode rows(String select, long userId) {
    String json = jdbc.sql("SELECT coalesce(jsonb_agg(t), '[]'::jsonb)::text FROM (" + select + ") t")
        .param("u", userId).query(String.class).single();
    return (ArrayNode) parse(json);
  }

  private JsonNode first(String select, long userId) {
    ArrayNode found = rows(select, userId);
    return found.isEmpty() ? mapper.createObjectNode() : found.get(0);
  }

  private JsonNode parse(String json) {
    try {
      return mapper.readTree(json);
    } catch (tools.jackson.core.JacksonException e) {
      throw new IllegalStateException(e);
    }
  }

  @Transactional(readOnly = true)
  public Map<String, Object> export(long userId) {
    String email = email(userId);
    JsonNode profile = first("""
        SELECT u.id, u.display_name AS name, u.username AS email, lower(u.role) AS role,
               CASE WHEN u.deleted_at IS NOT NULL THEN 'in trash' WHEN u.frozen THEN 'frozen'
                    WHEN NOT u.enabled THEN 'disabled' ELSE 'active' END AS status,
               CASE WHEN u.source = 'domain' THEN 'joined with an allowed email domain' ELSE 'added by an administrator' END
                 AS joined,
               u.created_at AS created, u.last_login_at AS last_sign_in, u.password_changed_at AS password_changed
          FROM users u WHERE u.id = :u""", userId);
    JsonNode security = first("""
        SELECT s.password_enabled AS password, s.mfa AS second_step, s.totp_enabled AS authenticator_app,
               s.email_code_enabled AS email_codes, s.phone IS NOT NULL AS phone_added,
               s.recovery_email IS NOT NULL AS recovery_email_added
          FROM user_security s WHERE s.user_id = :u""", userId);
    ArrayNode passkeys = rows("SELECT name, storage, created_at AS added FROM passkeys WHERE user_id = :u ORDER BY created_at",
        userId);
    ArrayNode groups = rows("""
        SELECT g.id, g.name FROM group_members m JOIN access_groups g ON g.id = m.group_id
         WHERE m.user_id = :u AND g.deleted_at IS NULL ORDER BY lower(g.name)""", userId);
    ArrayNode chats = chats(rows("SELECT id, created_at, updated_at, body FROM chats WHERE user_id = :u ORDER BY updated_at DESC LIMIT "
        + LIMIT, userId));
    ArrayNode library = rows("""
        SELECT kind, title, coalesce(content, body) AS text, note, created_at AS created, updated_at AS updated,
               deleted_at IS NOT NULL AS in_trash
          FROM library_items WHERE user_id = :u ORDER BY updated_at DESC LIMIT %d""".formatted(LIMIT), userId);
    ArrayNode reminders = rows("""
        SELECT title, due_at AS due, note_title AS note, done_at AS done, created_at AS created
          FROM reminders WHERE user_id = :u ORDER BY due_at DESC""", userId);
    ArrayNode notifications = rows("""
        SELECT kind, title, body, created_at AS sent, read_at AS read
          FROM notifications WHERE user_id = :u ORDER BY created_at DESC LIMIT %d""".formatted(LIMIT), userId);
    ArrayNode knowledge = rows("""
        SELECT d.title, d.type, d.group_id AS "group", d.status, d.created_at AS added, d.updated_at AS updated,
               d.deleted_at IS NOT NULL AS in_trash
          FROM documents d WHERE d.owner_id = :u ORDER BY d.created_at DESC LIMIT %d""".formatted(LIMIT), userId);
    ArrayNode requests = rows("""
        SELECT question, context, status, created_at AS created,
               CASE WHEN created_by = :u AND assignee_id = :u THEN 'asked and assigned'
                    WHEN created_by = :u THEN 'asked' ELSE 'assigned' END AS role
          FROM knowledge_requests WHERE created_by = :u OR assignee_id = :u ORDER BY created_at DESC""", userId);
    ArrayNode reviews = rows("""
        SELECT d.title, r.due_at AS due, r.last_reviewed_at AS last_reviewed, r.outdated
          FROM source_reviews r JOIN documents d ON d.id = r.document_id WHERE r.owner_id = :u ORDER BY r.due_at""", userId);
    ArrayNode reports = rows("""
        SELECT category, question, comment, status, resolution, submitted_at AS submitted
          FROM chat_reports WHERE submitted_by = :u ORDER BY submitted_at DESC""", userId);
    ArrayNode devices = devices(rows("""
        SELECT user_agent, address, created_at AS signed_in, last_seen_at AS last_active, revoked_at AS signed_out
          FROM user_sessions WHERE user_id = :u ORDER BY created_at DESC LIMIT 500""", userId));
    ArrayNode usage = rows("""
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
               count(*) FILTER (WHERE kind = 'synthesis') AS ai_answers,
               count(*) FILTER (WHERE kind = 'search') AS searches,
               coalesce(sum(coalesce(prompt_tokens, 0) + coalesce(completion_tokens, 0)), 0) AS tokens,
               round(coalesce(sum(cost_amount), 0)::numeric, 4) AS cost_usd
          FROM usage_events WHERE user_id = :u GROUP BY 1 ORDER BY 1 DESC""", userId);
    ArrayNode actions = rows("""
        SELECT at, action, target FROM audit_log WHERE actor_id = :u ORDER BY at DESC LIMIT %d""".formatted(LIMIT), userId);

    Map<String, Object> summary = new LinkedHashMap<>();
    summary.put("chats", chats.size());
    summary.put("notes", count(library, "note"));
    summary.put("saved_answers", count(library, "bookmark"));
    summary.put("prompts", count(library, "prompt"));
    summary.put("reminders", reminders.size());
    summary.put("knowledge_added", knowledge.size());
    summary.put("requests", requests.size());
    summary.put("reports", reports.size());
    summary.put("devices", devices.size());

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("exported_at", Instant.now().toString());
    out.put("person", profile);
    out.put("summary", summary);
    ObjectNode signIn = security.isObject() ? ((ObjectNode) security).deepCopy() : mapper.createObjectNode();
    signIn.set("passkeys", passkeys);
    out.put("sign_in", signIn);
    out.put("groups", groups);
    out.put("chats", chats);
    out.put("notes", only(library, "note"));
    out.put("saved_answers", only(library, "bookmark"));
    out.put("prompts", only(library, "prompt"));
    out.put("reminders", reminders);
    out.put("notifications", notifications);
    out.put("knowledge_added", knowledge);
    out.put("requests", requests);
    out.put("reviews", reviews);
    out.put("reports", reports);
    out.put("devices", devices);
    out.put("usage_by_month", usage);
    out.put("recorded_actions", actions);
    out.put("not_included", "Passwords, authenticator and passkey secrets, tokens, phone numbers and recovery addresses. "
        + "Company knowledge the person added stays with the company; it is listed by title only.");
    out.put("exported_for", email);
    return out;
  }

  /** Each chat as its title and its questions with the answers, as the person saw them. */
  private ArrayNode chats(ArrayNode stored) {
    ArrayNode out = mapper.createArrayNode();
    for (JsonNode chat : stored) {
      JsonNode body = chat.path("body");
      ObjectNode item = out.addObject();
      String title = body.path("title").asText("");
      ArrayNode turns = mapper.createArrayNode();
      for (JsonNode turn : body.path("turns")) {
        if (turn.path("deleted").asBoolean(false)) continue;
        ObjectNode entry = turns.addObject();
        entry.put("question", turn.path("input").path("question").asText(""));
        JsonNode response = turn.path("response");
        if (response.hasNonNull("answer")) entry.put("answer", response.path("answer").asText());
        ArrayNode sources = mapper.createArrayNode();
        for (JsonNode source : response.path("sources")) {
          if (source.hasNonNull("title")) sources.add(source.path("title").asText());
        }
        if (!sources.isEmpty()) entry.set("sources", sources);
      }
      item.put("title", title.isBlank() && !turns.isEmpty() ? turns.get(0).path("question").asText() : title);
      item.set("created", chat.path("created_at"));
      item.set("updated", chat.path("updated_at"));
      item.set("questions", turns);
    }
    return out;
  }

  /** Sign-ins with the browser and system read from the user agent; the raw string is not repeated. */
  private ArrayNode devices(ArrayNode sessions) {
    for (JsonNode session : sessions) {
      ObjectNode row = (ObjectNode) session;
      row.put("device", device(row.path("user_agent").asText("")));
      row.remove("user_agent");
    }
    return sessions;
  }

  static String device(String agent) {
    String ua = agent.toLowerCase(Locale.ROOT);
    String browser = ua.contains("edg/") ? "Edge" : ua.contains("opr/") ? "Opera" : ua.contains("firefox/") ? "Firefox"
        : ua.contains("chrome/") ? "Chrome" : ua.contains("safari/") ? "Safari" : ua.isBlank() ? "Unknown browser" : "Other browser";
    String system = ua.contains("windows") ? "Windows" : ua.contains("android") ? "Android"
        : ua.contains("iphone") || ua.contains("ipad") ? "iOS" : ua.contains("mac os") ? "macOS" : ua.contains("linux") ? "Linux"
        : "unknown system";
    return browser + " on " + system;
  }

  private ArrayNode only(ArrayNode library, String kind) {
    ArrayNode out = mapper.createArrayNode();
    for (JsonNode item : library) {
      if (!kind.equals(item.path("kind").asText())) continue;
      if (!(item.deepCopy() instanceof ObjectNode copy)) continue;
      copy.remove("kind");
      out.add(copy);
    }
    return out;
  }

  private static int count(ArrayNode library, String kind) {
    int n = 0;
    for (JsonNode item : library) if (kind.equals(item.path("kind").asText())) n++;
    return n;
  }

  /** Deletes or detaches the person's rows and returns how many of each; the caller has already checked the confirmation. */
  @Transactional
  public Map<String, Integer> erase(long actorId, long userId) {
    String email = email(userId);
    Map<String, Integer> counts = new LinkedHashMap<>();
    for (String[] table : OWNED) {
      counts.put(table[0], jdbc.sql("DELETE FROM " + table[0] + " WHERE " + table[1] + " = :u").param("u", userId).update());
    }
    counts.put("usage_events_detached", jdbc.sql("UPDATE usage_events SET user_id = NULL WHERE user_id = :u").param("u", userId).update());
    counts.put("chat_reports_detached", jdbc.sql(
        "UPDATE chat_reports SET submitted_by = NULL, submitted_by_name = 'Erased person' WHERE submitted_by = :u")
        .param("u", userId).update());
    audit.record(actorId, "personal-data.erase", email, counts.toString());
    return counts;
  }
}
