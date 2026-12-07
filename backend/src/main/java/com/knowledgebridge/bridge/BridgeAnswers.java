package com.knowledgebridge.bridge;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.query.AnswerService;
import com.knowledgebridge.query.QueryController;
import com.knowledgebridge.query.RetrievalService;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Answers a question asked from a chat app, always as the linked person: the same retrieval and answer path as the app,
 * so a person never sees more in Slack or Teams than in KnowledgeBridge. Every question is audited (without its text).
 */
@Service
public class BridgeAnswers {
  static final int MAX_QUESTION = 2000;

  private final AnswerService answers;
  private final RetrievalService retrieval;
  private final AuditService audit;
  private final String publicUrl;

  /** Plain wiring. */
  public BridgeAnswers(AnswerService answers, RetrievalService retrieval, AuditService audit,
      @Value("${KB_PUBLIC_URL:http://localhost:5173}") String publicUrl) {
    this.answers = answers;
    this.retrieval = retrieval;
    this.audit = audit;
    this.publicUrl = publicUrl.strip().replaceAll("/+$", "");
  }

  String sourceUrl(String id) {
    return publicUrl + "/sources/" + id;
  }

  /** A full AI answer with up to five source links, in chat Markdown (Slack mrkdwn links when {@code slack}). */
  public String answer(KbPrincipal user, String channel, String question, boolean slack) {
    audit.record(user.id(), "bridge.ask", channel, null);
    AnswerService.Outcome outcome = answers.answer(user, question, UUID.randomUUID().toString(), null);
    QueryController.Result result = outcome.result();
    StringBuilder out = new StringBuilder();
    String text = result.answer() != null && !result.answer().isBlank() ? result.answer()
        : result.message() != null && !result.message().isBlank() ? result.message() : "No answer was found in the knowledge you can read.";
    out.append(text.strip());
    List<QueryController.SourceView> sources = result.sources() == null ? List.of() : result.sources();
    if (!sources.isEmpty()) {
      out.append(slack ? "\n\n*Sources*" : "\n\n**Sources**");
      sources.stream().limit(5).forEach(s -> out.append("\n• ").append(link(s.title(), sourceUrl(s.id()), slack)));
    }
    return out.toString();
  }

  /** The best passages only (no model call), for Teams, which waits at most five seconds. */
  public String passages(KbPrincipal user, String channel, String question) {
    audit.record(user.id(), "bridge.search", channel, null);
    List<RetrievalService.Hit> hits = retrieval.search(user, question).stream().limit(3).toList();
    if (hits.isEmpty()) return "Nothing in the knowledge you can read matches that.";
    StringBuilder out = new StringBuilder();
    for (RetrievalService.Hit hit : hits) {
      out.append("**").append(link(hit.document().title(), sourceUrl(hit.document().id().toString()), false)).append("**\n\n");
      hit.passages().stream().limit(1).forEach(p -> out.append("> ").append(clip(p.text())).append("\n\n"));
    }
    return out.toString().strip();
  }

  private static String clip(String text) {
    String flat = text.replaceAll("\\s+", " ").strip();
    return flat.length() <= 400 ? flat : flat.substring(0, 399) + "…";
  }

  private static String link(String title, String url, boolean slack) {
    String safe = title.replace("|", "/").replace(">", "").replace("<", "").replace("]", ")").replace("[", "(");
    return slack ? "<" + url + "|" + safe + ">" : "[" + safe + "](" + url + ")";
  }

  /** Help text for both apps. */
  public static String help(String prefix) {
    return prefix + " <question> asks KnowledgeBridge with your own access.\n" + prefix
        + " link gives a code to connect this chat account (enter it in KnowledgeBridge under Plugins > Chat apps).\n" + prefix
        + " unlink disconnects it.";
  }

  static String clean(String question) {
    String q = question == null ? "" : question.strip();
    return q.length() > MAX_QUESTION ? q.substring(0, MAX_QUESTION) : q;
  }
}
