package com.knowledgebridge.ai;

import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Picks the client for a model's protocol. gemini and ollama are served by their OpenAI-compatible endpoints.
 *
 * <p>Hosted providers fail now and then for reasons that pass in a second or two: a rate limit (429), a server error, a
 * route that is momentarily unavailable (OpenRouter answers 404 when no provider can take the request), an empty or
 * unreadable reply. Those are retried twice with a short pause before the failure is reported. Anything that will not
 * change on its own (a rejected key, a bad request) is reported at once.
 */
@Component
public class LlmRouter {
  public static final Set<String> SUPPORTED_PROTOCOLS = Set.of("openai-compatible", "anthropic", "gemini", "ollama");
  private static final Logger log = LoggerFactory.getLogger(LlmRouter.class);
  private static final Pattern TRANSIENT = Pattern.compile(
      "provider HTTP (404|408|409|425|429|5\\d\\d)|provider unreachable|provider returned no content|provider returned unreadable JSON");

  private final OpenAiCompatibleClient openAiCompatible;
  private final AnthropicClient anthropic;
  private final long[] pausesMillis;
  private com.knowledgebridge.query.AnswerDiagnostics diagnostics;

  @Autowired(required = false)
  void setDiagnostics(com.knowledgebridge.query.AnswerDiagnostics diagnostics) {
    this.diagnostics = diagnostics;
  }

  @Autowired
  public LlmRouter(OpenAiCompatibleClient openAiCompatible, AnthropicClient anthropic) {
    this(openAiCompatible, anthropic, new long[] {800, 2000});
  }

  LlmRouter(OpenAiCompatibleClient openAiCompatible, AnthropicClient anthropic, long[] pausesMillis) {
    this.openAiCompatible = openAiCompatible;
    this.anthropic = anthropic;
    this.pausesMillis = pausesMillis;
  }

  static boolean transientFailure(LlmClient.ProviderException e) {
    return e.getMessage() != null && TRANSIENT.matcher(e.getMessage()).find();
  }

  public LlmClient.Completion complete(LlmClient.Target target, String system, String user, Map<String, Object> schema) {
    for (int attempt = 0; ; attempt++) {
      try {
        LlmClient.Completion done = once(target, system, user, schema);
        TokenMeter.add(done);
        return done;
      } catch (LlmClient.ProviderException e) {
        if (attempt >= pausesMillis.length || !transientFailure(e)) throw e;
        log.warn("Provider call failed ({}); retry {} of {}", e.getMessage(), attempt + 1, pausesMillis.length);
        if (diagnostics != null) diagnostics.providerRetry(e.getMessage());
        try {
          Thread.sleep(pausesMillis[attempt]);
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          throw e;
        }
      }
    }
  }

  private LlmClient.Completion once(LlmClient.Target target, String system, String user, Map<String, Object> schema) {
    return switch (target.protocol()) {
      case "anthropic" -> anthropic.complete(target, system, user, schema);
      case "openai-compatible", "gemini", "ollama" -> openAiCompatible.complete(target, system, user, schema);
      default -> throw new LlmClient.ProviderException("unsupported protocol " + target.protocol(), null);
    };
  }
}
