package com.knowledgebridge.library;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.time.Instant;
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
import org.springframework.web.bind.annotation.RestController;

/**
 * A person's own reminders and notification list. A reminder that has come due becomes a notification the next time the
 * list is read, so no background job is needed. Everything is scoped to the signed-in user.
 */
@RestController
@RequestMapping("/api")
public class AlertsController {
  static final int MAX_PENDING_REMINDERS = 200;
  static final int MAX_NOTIFICATIONS = 300;

  public record Reminder(String id, String title, String dueAt, String noteId, String noteTitle, String firedAt, String doneAt, String createdAt, String chatId, String chatTitle,
      String link, String linkTitle, List<Link> links) {}

  /** One thing a reminder opens: an in-app path and the name that was picked. */
  public record Link(String to, String title) {}

  static final int MAX_LINKS = 10;

  public record ReminderInput(String title, String dueAt, String noteId, String noteTitle, String chatId, String chatTitle,
      String link, String linkTitle, List<Link> links) {}

  public record Done(Boolean done) {}

  public record Notification(String id, String kind, String title, String body, String tag, JsonNode meta, String createdAt, String readAt) {}

  public record NotificationInput(String kind, String title, String body, String tag, JsonNode meta) {}

  public record Read(List<String> ids) {}

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;

  public AlertsController(JdbcClient jdbc, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.mapper = mapper;
  }

  private static UUID id(String raw) {
    try {
      return UUID.fromString(raw);
    } catch (IllegalArgumentException | NullPointerException e) {
      throw new NotFoundException();
    }
  }

  private static String text(String value, int max, boolean required, String reason) {
    String clean = value == null ? "" : value.strip();
    if ((required && clean.isEmpty()) || clean.length() > max) throw new Rejected(reason);
    return clean.isEmpty() ? null : clean;
  }

  private static String iso(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
    OffsetDateTime at = rs.getObject(column, OffsetDateTime.class);
    return at == null ? null : at.toInstant().toString();
  }

  // ---- reminders -----------------------------------------------------------------------------------------------

  private Reminder reminder(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Reminder(rs.getString("id"), rs.getString("title"), iso(rs, "due_at"), rs.getString("note_id"), rs.getString("note_title"),
        iso(rs, "fired_at"), iso(rs, "done_at"), iso(rs, "created_at"), rs.getString("chat_id"), rs.getString("chat_title"),
        rs.getString("link"), rs.getString("link_title"), links(rs.getString("links")));
  }

  private List<Link> links(String json) {
    if (json == null || json.isBlank()) return List.of();
    try {
      return List.of(mapper.readValue(json, Link[].class));
    } catch (tools.jackson.core.JacksonException e) {
      return List.of();
    }
  }

  /** Every link checked like a single one: an in-app path and a short name; at most {@link #MAX_LINKS}. */
  private String linksJson(List<Link> raw) {
    if (raw == null || raw.isEmpty()) return "[]";
    if (raw.size() > MAX_LINKS) throw new Rejected("links");
    List<Link> clean = raw.stream().map(l -> new Link(link(l == null ? null : l.to()), text(l == null ? null : l.title(), 200, true, "link")))
        .filter(l -> l.to() != null).toList();
    try {
      return mapper.writeValueAsString(clean);
    } catch (tools.jackson.core.JacksonException e) {
      throw new Rejected("links");
    }
  }

  @GetMapping("/reminders")
  List<Reminder> reminders() {
    KbPrincipal user = CurrentUser.require();
    return jdbc.sql("SELECT * FROM reminders WHERE user_id = :u ORDER BY (done_at IS NOT NULL), due_at LIMIT 400")
        .param("u", user.id()).query((rs, i) -> reminder(rs)).list();
  }

  @PostMapping("/reminders")
  ResponseEntity<Reminder> addReminder(@RequestBody ReminderInput in) {
    KbPrincipal user = CurrentUser.require();
    String title = text(in.title(), 300, true, "title");
    Instant due;
    try {
      due = Instant.parse(in.dueAt());
    } catch (RuntimeException e) {
      throw new Rejected("due");
    }
    if (due.isBefore(Instant.now().minusSeconds(120)) || due.isAfter(Instant.now().plusSeconds(366L * 86_400))) throw new Rejected("due");
    long pending = jdbc.sql("SELECT count(*) FROM reminders WHERE user_id = :u AND done_at IS NULL AND fired_at IS NULL").param("u", user.id()).query(Long.class).single();
    if (pending >= MAX_PENDING_REMINDERS) throw new Rejected("reminders-full");
    UUID note = in.noteId() == null || in.noteId().isBlank() ? null : id(in.noteId());
    UUID id = UUID.randomUUID();
    String link = link(in.link());
    jdbc.sql("""
        INSERT INTO reminders(id, user_id, title, due_at, note_id, note_title, chat_id, chat_title, link, link_title, links)
        VALUES (:id, :u, :t, :d, :n, :nt, :c, :ct, :l, :lt, CAST(:links AS jsonb))""")
        .param("links", linksJson(in.links()))
        .param("l", link).param("lt", link == null ? null : text(in.linkTitle(), 200, false, "link"))
        .param("id", id).param("u", user.id()).param("t", title).param("d", java.sql.Timestamp.from(due)).param("n", note)
        .param("nt", text(in.noteTitle(), 200, false, "note")).param("c", text(in.chatId(), 100, false, "chat")).param("ct", text(in.chatTitle(), 200, false, "chat")).update();
    Reminder created = jdbc.sql("SELECT * FROM reminders WHERE id = :id").param("id", id).query((rs, i) -> reminder(rs)).single();
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  /** An in-app path ("/knowledge/folders/..."): one leading slash, no scheme, host or backslash; anything else is rejected. */
  private static String link(String raw) {
    if (raw == null || raw.isBlank()) return null;
    String link = raw.strip();
    if (!link.startsWith("/") || link.startsWith("//") || link.contains("\\") || link.contains("://") || link.length() > 300) throw new Rejected("link");
    return link;
  }

  @PutMapping("/reminders/{id}")
  Reminder complete(@PathVariable String id, @RequestBody Done body) {
    KbPrincipal user = CurrentUser.require();
    UUID uuid = id(id);
    int changed = jdbc.sql("UPDATE reminders SET done_at = CASE WHEN :d THEN COALESCE(done_at, now()) ELSE NULL END WHERE id = :id AND user_id = :u")
        .param("d", Boolean.TRUE.equals(body.done())).param("id", uuid).param("u", user.id()).update();
    if (changed == 0) throw new NotFoundException();
    return jdbc.sql("SELECT * FROM reminders WHERE id = :id").param("id", uuid).query((rs, i) -> reminder(rs)).single();
  }

  @DeleteMapping("/reminders/{id}")
  ResponseEntity<Void> removeReminder(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    if (jdbc.sql("DELETE FROM reminders WHERE id = :id AND user_id = :u").param("id", id(id)).param("u", user.id()).update() == 0) throw new NotFoundException();
    return ResponseEntity.noContent().build();
  }

  // ---- notifications -------------------------------------------------------------------------------------------

  private Notification notification(java.sql.ResultSet rs) throws java.sql.SQLException {
    JsonNode meta;
    try {
      String json = rs.getString("meta");
      meta = json == null ? null : mapper.readTree(json);
    } catch (tools.jackson.core.JacksonException e) {
      meta = null;
    }
    return new Notification(rs.getString("id"), rs.getString("kind"), rs.getString("title"), rs.getString("body"), rs.getString("tag"), meta,
        iso(rs, "created_at"), iso(rs, "read_at"));
  }

  @GetMapping("/notifications")
  List<Notification> notifications() {
    KbPrincipal user = CurrentUser.require();
    // Reminders that have come due turn into notifications exactly once.
    jdbc.sql("""
        WITH due AS (
          UPDATE reminders SET fired_at = now()
           WHERE user_id = :u AND fired_at IS NULL AND done_at IS NULL AND due_at <= now()
           RETURNING id, title, note_id, note_title, chat_id, chat_title, due_at, link, link_title, links)
        INSERT INTO notifications(id, user_id, kind, title, body, tag, meta)
        SELECT gen_random_uuid(), :u, 'reminder', title, COALESCE(note_title, chat_title, link_title), 'reminder',
               jsonb_strip_nulls(jsonb_build_object('reminderId', id::text, 'noteId', note_id::text, 'noteTitle', note_title,
                 'chatId', chat_id, 'chatTitle', chat_title, 'dueAt', due_at, 'link', link, 'linkTitle', link_title, 'links', links))
          FROM due""").param("u", user.id()).update();
    return jdbc.sql("SELECT * FROM notifications WHERE user_id = :u ORDER BY created_at DESC LIMIT " + MAX_NOTIFICATIONS)
        .param("u", user.id()).query((rs, i) -> notification(rs)).list();
  }

  /** Security and system notices raised by the app for this person; the same tag is only kept once an hour. */
  @PostMapping("/notifications")
  ResponseEntity<Notification> addNotification(@RequestBody NotificationInput in) {
    KbPrincipal user = CurrentUser.require();
    String kind = in.kind();
    if (!"security".equals(kind) && !"system".equals(kind)) throw new Rejected("kind");
    String title = text(in.title(), 200, true, "title");
    String tag = text(in.tag(), 60, false, "tag");
    if (in.meta() != null && (!in.meta().isObject() || in.meta().toString().length() > 2000)) throw new Rejected("meta");
    if (tag != null) {
      var recent = jdbc.sql("SELECT * FROM notifications WHERE user_id = :u AND tag = :t AND created_at > now() - interval '55 minutes' ORDER BY created_at DESC LIMIT 1")
          .param("u", user.id()).param("t", tag).query((rs, i) -> notification(rs)).optional();
      if (recent.isPresent()) return ResponseEntity.ok(recent.get());
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO notifications(id, user_id, kind, title, body, tag, meta) VALUES (:id, :u, :k, :t, :b, :tag, CAST(:m AS jsonb))")
        .param("id", id).param("u", user.id()).param("k", kind).param("t", title).param("b", text(in.body(), 1000, false, "body"))
        .param("tag", tag).param("m", in.meta() == null ? null : in.meta().toString()).update();
    Notification created = jdbc.sql("SELECT * FROM notifications WHERE id = :id").param("id", id).query((rs, i) -> notification(rs)).single();
    return ResponseEntity.status(HttpStatus.CREATED).body(created);
  }

  /** Marks the given notifications (all of them when none are named) as read. */
  @PostMapping("/notifications/read")
  ResponseEntity<Void> markRead(@RequestBody(required = false) Read body) {
    KbPrincipal user = CurrentUser.require();
    if (body == null || body.ids() == null || body.ids().isEmpty()) {
      jdbc.sql("UPDATE notifications SET read_at = now() WHERE user_id = :u AND read_at IS NULL").param("u", user.id()).update();
    } else {
      for (String raw : body.ids().stream().limit(300).toList()) {
        jdbc.sql("UPDATE notifications SET read_at = now() WHERE id = :id AND user_id = :u AND read_at IS NULL").param("id", id(raw)).param("u", user.id()).update();
      }
    }
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/notifications/{id}")
  ResponseEntity<Void> removeNotification(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    if (jdbc.sql("DELETE FROM notifications WHERE id = :id AND user_id = :u").param("id", id(id)).param("u", user.id()).update() == 0) throw new NotFoundException();
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/notifications")
  ResponseEntity<Void> clearNotifications() {
    KbPrincipal user = CurrentUser.require();
    jdbc.sql("DELETE FROM notifications WHERE user_id = :u").param("u", user.id()).update();
    return ResponseEntity.noContent().build();
  }
}
