package com.knowledgebridge.ai;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * Anthropic Messages API with output_config.format (structured outputs).
 * https://platform.claude.com/docs/en/build-with-claude/structured-outputs
 */
@Component
public class AnthropicClient implements LlmClient {
  static final String VERSION = "2023-06-01";

  private final ObjectMapper mapper;

  public AnthropicClient(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public Completion complete(Target target, String system, String user, Map<String, Object> schema) {
    String base = EndpointGuard.check(target.endpoint(), target.hosting());
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("model", target.providerModel());
    body.put("max_tokens", target.maxOutputTokens());
    body.put("system", system);
    body.put("messages", List.of(Map.of("role", "user", "content", user)));
    body.put("output_config", Map.of("format", Map.of("type", "json_schema", "schema", schema)));

    Map<String, String> headers = new HashMap<>();
    headers.put("anthropic-version", VERSION);
    if (target.apiKey() != null && !target.apiKey().isBlank()) headers.put("x-api-key", target.apiKey());
    try {
      SafeHttp.Response response = SafeHttp.postJson(base + "/v1/messages", headers,
          mapper.writeValueAsString(body), target.timeoutSeconds());
      if (response.status() != 200) throw new ProviderException("provider HTTP " + response.status() + SafeHttp.reason(response.body(), target.apiKey()), null);
      JsonNode root = mapper.readTree(response.body());
      // A refusal still returns 200 and its text may not match the schema; an empty body makes the caller report a gap.
      String text = "";
      if (!"refusal".equals(root.path("stop_reason").asText())) {
        for (JsonNode block : root.path("content")) {
          if ("text".equals(block.path("type").asText())) {
            text = block.path("text").asText("");
            break;
          }
        }
      }
      // Anthropic reports the input in three parts that are added together: input_tokens counts only what was neither read from nor
      // written to the cache (platform.claude.com, prompt caching: total input = cache_read + cache_creation + input_tokens).
      JsonNode usage = root.path("usage");
      int cacheRead = usage.path("cache_read_input_tokens").asInt(0);
      int input = usage.path("input_tokens").asInt(0) + usage.path("cache_creation_input_tokens").asInt(0) + cacheRead;
      int output = usage.path("output_tokens").asInt(0);
      return new Completion(text, input, output, null, cacheRead, input + output);
    } catch (JacksonException e) {
      throw new ProviderException("provider returned unreadable JSON", e);
    }
  }
}
