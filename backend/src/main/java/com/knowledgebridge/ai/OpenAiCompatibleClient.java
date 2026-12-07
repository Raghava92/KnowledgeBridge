package com.knowledgebridge.ai;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.net.URI;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * Chat Completions with a strict JSON-schema response. Covers OpenAI, OpenRouter, Google Gemini's OpenAI-compatible
 * endpoint, Hugging Face router, Ollama /v1, Groq and any other server speaking the same protocol.
 * temperature/top_p are not sent: several current models reject them, and a rejected parameter would fail every call.
 */
@Component
public class OpenAiCompatibleClient implements LlmClient {
  private final ObjectMapper mapper;

  public OpenAiCompatibleClient(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public Completion complete(Target target, String system, String user, Map<String, Object> schema) {
    String base = EndpointGuard.check(target.endpoint(), target.hosting());
    String host = URI.create(base).getHost().toLowerCase();
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("model", target.providerModel());
    // OpenAI's newer models reject max_tokens; every other compatible server accepts it.
    body.put(host.equals("api.openai.com") ? "max_completion_tokens" : "max_tokens", target.maxOutputTokens());
    body.put("messages", List.of(Map.of("role", "system", "content", system), Map.of("role", "user", "content", user)));
    body.put("response_format", Map.of("type", "json_schema",
        "json_schema", Map.of("name", "grounded_answer", "strict", true, "schema", schema)));
    if (host.endsWith("openrouter.ai")) {
      body.put("provider", Map.of("require_parameters", true));
      // OpenRouter reports what the call was charged, so cost is measured rather than estimated.
      body.put("usage", Map.of("include", true));
    }

    Map<String, String> headers = new HashMap<>();
    if (target.apiKey() != null && !target.apiKey().isBlank()) headers.put("Authorization", "Bearer " + target.apiKey());
    try {
      SafeHttp.Response response = SafeHttp.postJson(base + "/chat/completions", headers,
          mapper.writeValueAsString(body), target.timeoutSeconds());
      if (response.status() != 200) throw new ProviderException("provider HTTP " + response.status() + SafeHttp.reason(response.body(), target.apiKey()), null);
      JsonNode root = mapper.readTree(response.body());
      JsonNode content = root.path("choices").path(0).path("message").path("content");
      if (content.isMissingNode() || content.isNull()) throw new ProviderException("provider returned no content", null);
      JsonNode usage = root.path("usage");
      // OpenRouter always reports the charge; other servers do not, and a made-up number is never recorded.
      Double cost = host.endsWith("openrouter.ai") && usage.path("cost").isNumber() ? usage.path("cost").asDouble() : null;
      // prompt_tokens already includes cached tokens, completion_tokens already includes reasoning tokens (OpenAI reference); total_tokens is
      // the provider's own sum (Gemini's compatibility layer can report more than prompt + completion because thinking is billed separately).
      return new Completion(content.asText(), usage.path("prompt_tokens").asInt(0), usage.path("completion_tokens").asInt(0),
          cost, usage.path("prompt_tokens_details").path("cached_tokens").asInt(0), usage.path("total_tokens").asInt(0));
    } catch (JacksonException e) {
      throw new ProviderException("provider returned unreadable JSON", e);
    }
  }
}
