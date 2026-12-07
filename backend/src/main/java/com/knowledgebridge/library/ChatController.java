package com.knowledgebridge.library;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * A person's chat history. The browser keeps the working copy and saves each changed chat here, so history survives closing
 * the app and follows the person to other devices. Every query is limited to the signed-in person's own rows: another
 * person's chat id behaves exactly like an id that does not exist. A chat body is the browser's JSON (questions, answers,
 * citations), at most {@value #MAX_BYTES} bytes; a person keeps at most {@value #MAX_CHATS} chats, the oldest going first.
 */
@RestController
@RequestMapping("/api/chats")
public class ChatController {
  static final int MAX_BYTES = 1_000_000;
  static final int MAX_CHATS = 500;
  static final int LIST_LIMIT = 200;

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;

  public ChatController(JdbcClient jdbc, ObjectMapper mapper) {
    this.jdbc = jdbc;
    this.mapper = mapper;
  }

  /** One saved chat: its id and the browser's JSON for it. */
  public record Chat(String id, JsonNode body) {}

  /** The signed-in person's most recent chats, newest first. */
  @GetMapping
  List<Chat> list() {
    KbPrincipal user = CurrentUser.require();
    return jdbc.sql("SELECT id, body::text FROM chats WHERE user_id = :u ORDER BY updated_at DESC LIMIT :n")
        .param("u", user.id()).param("n", LIST_LIMIT)
        .query((rs, i) -> new Chat(rs.getString(1), read(rs.getString(2)))).list();
  }

  /** Creates or replaces one of the signed-in person's chats; a chat id that belongs to someone else is not found. */
  @PutMapping("/{id}")
  @Transactional
  ResponseEntity<Void> save(@PathVariable String id, @RequestBody String body) {
    KbPrincipal user = CurrentUser.require();
    UUID chatId = parseId(id);
    if (body == null || body.length() > MAX_BYTES) throw new Rejected("chat-too-large");
    JsonNode json = read(body);
    if (json == null || !json.isObject() || !id.equals(json.path("id").asText())) throw new Rejected("chat");
    int written = jdbc.sql("""
        INSERT INTO chats(id, user_id, body) VALUES (:id, :u, CAST(:b AS jsonb))
        ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, updated_at = now() WHERE chats.user_id = EXCLUDED.user_id""")
        .param("id", chatId).param("u", user.id()).param("b", body).update();
    if (written == 0) return ResponseEntity.notFound().build();
    jdbc.sql("""
        DELETE FROM chats WHERE user_id = :u AND id IN (
          SELECT id FROM chats WHERE user_id = :u ORDER BY updated_at DESC OFFSET :max)""")
        .param("u", user.id()).param("max", MAX_CHATS).update();
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@PathVariable String id) {
    KbPrincipal user = CurrentUser.require();
    jdbc.sql("DELETE FROM chats WHERE id = :id AND user_id = :u").param("id", parseId(id)).param("u", user.id()).update();
    return ResponseEntity.noContent().build();
  }

  /** Deletes every chat of the signed-in person (Clear history). */
  @DeleteMapping
  ResponseEntity<Void> clear() {
    KbPrincipal user = CurrentUser.require();
    jdbc.sql("DELETE FROM chats WHERE user_id = :u").param("u", user.id()).update();
    return ResponseEntity.noContent().build();
  }

  private static UUID parseId(String id) {
    try {
      return UUID.fromString(id);
    } catch (IllegalArgumentException e) {
      throw new Rejected("chat");
    }
  }

  private JsonNode read(String text) {
    try {
      return mapper.readTree(text);
    } catch (JacksonException e) {
      return null;
    }
  }
}
