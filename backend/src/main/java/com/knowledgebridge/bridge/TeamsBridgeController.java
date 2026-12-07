package com.knowledgebridge.bridge;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * A Microsoft Teams outgoing webhook: people @mention KnowledgeBridge in a channel. Teams signs the body with the webhook's
 * security token (KB_TEAMS_WEBHOOK_SECRET; none means off) and waits at most five seconds, so the reply is the best
 * passages from the linked person's groups, not a model answer. {@code link} gives a one-time code; unlinked people are
 * told to link. The reply is visible in the channel, so it carries only what the asker may read and they chose to ask there.
 */
@RestController
public class TeamsBridgeController {
  private final BridgeLinks links;
  private final BridgeAnswers answers;
  private final ObjectMapper mapper;
  private final String secret;

  /** Plain wiring. */
  public TeamsBridgeController(BridgeLinks links, BridgeAnswers answers, ObjectMapper mapper,
      @Value("${KB_TEAMS_WEBHOOK_SECRET:}") String secret) {
    this.links = links;
    this.answers = answers;
    this.mapper = mapper;
    this.secret = secret;
  }

  private static Map<String, String> reply(String text) {
    return Map.of("type", "message", "text", text);
  }

  /** The text without the bot mention ({@code <at>Name</at>}) and without HTML. */
  static String question(String text) {
    return text == null ? "" : text.replaceAll("(?s)<at>.*?</at>", " ").replaceAll("<[^>]+>", " ").replace("&nbsp;", " ")
        .replaceAll("\\s+", " ").strip();
  }

  @PostMapping(value = "/api/bridge/teams/message", produces = MediaType.APPLICATION_JSON_VALUE)
  ResponseEntity<Map<String, String>> message(@RequestBody byte[] body,
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
    if (secret.isBlank()) return ResponseEntity.notFound().build();
    if (!ChatSignatures.teams(secret, authorization, body)) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
    JsonNode activity;
    try {
      activity = mapper.readTree(body);
    } catch (JacksonException e) {
      return ResponseEntity.badRequest().build();
    }
    String account = activity.path("from").path("aadObjectId").asText("");
    if (account.isEmpty()) account = activity.path("from").path("id").asText("");
    if (account.isEmpty() || account.length() > 200) return ResponseEntity.badRequest().build();
    String text = BridgeAnswers.clean(question(activity.path("text").asText("")));
    if (text.isEmpty() || text.equalsIgnoreCase("help")) return ResponseEntity.ok(reply(BridgeAnswers.help("@KnowledgeBridge")));
    if (text.equalsIgnoreCase("link")) {
      String code = links.code("teams", account, activity.path("from").path("name").asText(null));
      return ResponseEntity.ok(reply("Link code: **" + code + "** (valid for " + BridgeLinks.CODE_MINUTES
          + " minutes). Open KnowledgeBridge > Plugins > Chat apps and enter it. Only you should use this code."));
    }
    if (text.equalsIgnoreCase("unlink")) {
      links.unlinkAccount("teams", account);
      return ResponseEntity.ok(reply("Your Teams account is no longer linked to KnowledgeBridge."));
    }
    var person = links.person("teams", account);
    if (person.isEmpty()) return ResponseEntity.ok(reply("Link your account first: mention KnowledgeBridge with the word link."));
    return ResponseEntity.ok(reply(answers.passages(person.get(), "teams", text)));
  }
}
