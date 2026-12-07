package com.knowledgebridge.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient.ProviderException;
import com.knowledgebridge.ai.LlmClient.Target;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Each client against a fake loopback server: exact paths, headers and body fields the providers document. */
class LlmClientContractTest {
  private static final String KEY = "sk-contract-test-key";
  private static final Map<String, Object> SCHEMA = Map.of("type", "object", "additionalProperties", false,
      "required", java.util.List.of("ok"), "properties", Map.of("ok", Map.of("type", "boolean")));

  private final ObjectMapper mapper = new ObjectMapper();
  private HttpServer server;
  private final AtomicReference<String> path = new AtomicReference<>();
  private final Map<String, String> headers = new HashMap<>();
  private final AtomicReference<JsonNode> body = new AtomicReference<>();
  private volatile int status = 200;
  private volatile String reply = "{}";
  private volatile String redirectTo;

  @BeforeEach
  void start() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", exchange -> {
      path.set(exchange.getRequestURI().getPath());
      exchange.getRequestHeaders().forEach((k, v) -> headers.put(k.toLowerCase(), v.get(0)));
      body.set(mapper.readTree(exchange.getRequestBody().readAllBytes()));
      if (redirectTo != null) exchange.getResponseHeaders().add("Location", redirectTo);
      byte[] out = reply.getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(status, out.length);
      exchange.getResponseBody().write(out);
      exchange.close();
    });
    server.start();
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  private Target target(String protocol, String base) {
    return new Target("id-1", "local", protocol, "http://127.0.0.1:" + server.getAddress().getPort() + base, "provider-model",
        KEY, 700, 30);
  }

  @Test
  void openAiCompatibleSendsAStrictSchemaWithBearerAuthAndNoSamplingParameters() {
    reply = "{\"choices\":[{\"message\":{\"content\":\"{\\\"ok\\\":true}\"}}],\"usage\":{\"prompt_tokens\":11,\"completion_tokens\":3}}";

    var completion = new OpenAiCompatibleClient(mapper).complete(target("openai-compatible", "/v1"), "sys", "usr", SCHEMA);

    assertThat(path.get()).isEqualTo("/v1/chat/completions");
    assertThat(headers.get("authorization")).isEqualTo("Bearer " + KEY);
    JsonNode sent = body.get();
    assertThat(sent.path("model").asText()).isEqualTo("provider-model");
    assertThat(sent.path("max_tokens").asInt()).isEqualTo(700);
    assertThat(sent.has("temperature")).isFalse();
    assertThat(sent.path("response_format").path("type").asText()).isEqualTo("json_schema");
    assertThat(sent.path("response_format").path("json_schema").path("strict").asBoolean()).isTrue();
    assertThat(sent.path("messages").get(0).path("role").asText()).isEqualTo("system");
    assertThat(completion.content()).isEqualTo("{\"ok\":true}");
    assertThat(completion.promptTokens()).isEqualTo(11);
    assertThat(completion.completionTokens()).isEqualTo(3);
  }

  @Test
  void openAiCompatibleKeepsTheProvidersOwnTotalWhichCanExceedInputPlusOutput() {
    // Gemini's compatibility layer bills thinking separately: total_tokens is larger than prompt + completion.
    reply = "{\"choices\":[{\"message\":{\"content\":\"{\\\"ok\\\":true}\"}}],\"usage\":{\"prompt_tokens\":100,\"completion_tokens\":20,\"total_tokens\":175,\"prompt_tokens_details\":{\"cached_tokens\":40}}}";

    var completion = new OpenAiCompatibleClient(mapper).complete(target("openai-compatible", "/v1"), "sys", "usr", SCHEMA);

    assertThat(completion.promptTokens()).isEqualTo(100);
    assertThat(completion.completionTokens()).isEqualTo(20);
    assertThat(completion.totalTokens()).isEqualTo(175);
    assertThat(completion.cachedTokens()).isEqualTo(40);
  }

  @Test
  void aReplyWithoutUsageReportsNothingInsteadOfInventingNumbers() {
    reply = "{\"choices\":[{\"message\":{\"content\":\"{\\\"ok\\\":true}\"}}]}";

    var completion = new OpenAiCompatibleClient(mapper).complete(target("openai-compatible", "/v1"), "sys", "usr", SCHEMA);

    assertThat(completion.promptTokens()).isZero();
    assertThat(completion.completionTokens()).isZero();
    assertThat(completion.totalTokens()).isZero();
  }

  @Test
  void anthropicInputIsTheSumOfUncachedCacheWrittenAndCacheReadTokens() {
    reply = "{\"stop_reason\":\"end_turn\",\"content\":[{\"type\":\"text\",\"text\":\"{\\\"ok\\\":true}\"}],\"usage\":{\"input_tokens\":50,\"cache_creation_input_tokens\":300,\"cache_read_input_tokens\":1000,\"output_tokens\":25}}";

    var completion = new AnthropicClient(mapper).complete(target("anthropic", ""), "sys", "usr", SCHEMA);

    assertThat(completion.promptTokens()).isEqualTo(1350);
    assertThat(completion.completionTokens()).isEqualTo(25);
    assertThat(completion.totalTokens()).isEqualTo(1375);
    assertThat(completion.cachedTokens()).isEqualTo(1000);
  }

  @Test
  void anthropicUsesMessagesApiHeadersAndOutputConfig() {
    reply = "{\"stop_reason\":\"end_turn\",\"content\":[{\"type\":\"text\",\"text\":\"{\\\"ok\\\":true}\"}],\"usage\":{\"input_tokens\":9,\"output_tokens\":2}}";

    var completion = new AnthropicClient(mapper).complete(target("anthropic", ""), "sys", "usr", SCHEMA);

    assertThat(path.get()).isEqualTo("/v1/messages");
    assertThat(headers.get("x-api-key")).isEqualTo(KEY);
    assertThat(headers.get("anthropic-version")).isEqualTo("2023-06-01");
    JsonNode sent = body.get();
    assertThat(sent.path("system").asText()).isEqualTo("sys");
    assertThat(sent.path("messages").get(0).path("content").asText()).isEqualTo("usr");
    assertThat(sent.path("output_config").path("format").path("type").asText()).isEqualTo("json_schema");
    assertThat(sent.path("max_tokens").asInt()).isEqualTo(700);
    assertThat(completion.content()).isEqualTo("{\"ok\":true}");
    assertThat(completion.promptTokens()).isEqualTo(9);
  }

  @Test
  void anAnthropicRefusalYieldsNoContentSoTheCallerReportsAGap() {
    reply = "{\"stop_reason\":\"refusal\",\"content\":[{\"type\":\"text\",\"text\":\"I can't help\"}],\"usage\":{}}";

    assertThat(new AnthropicClient(mapper).complete(target("anthropic", ""), "s", "u", SCHEMA).content()).isEmpty();
  }

  @Test
  void routerSendsGeminiAndOllamaThroughTheOpenAiCompatibleClient() {
    reply = "{\"choices\":[{\"message\":{\"content\":\"{}\"}}]}";
    LlmRouter router = new LlmRouter(new OpenAiCompatibleClient(mapper), new AnthropicClient(mapper));

    router.complete(target("gemini", "/v1beta/openai"), "s", "u", SCHEMA);
    assertThat(path.get()).isEqualTo("/v1beta/openai/chat/completions");
    router.complete(target("ollama", "/v1"), "s", "u", SCHEMA);
    assertThat(path.get()).isEqualTo("/v1/chat/completions");
    assertThatThrownBy(() -> router.complete(target("custom", ""), "s", "u", SCHEMA)).isInstanceOf(ProviderException.class);
  }

  @Test
  void errorStatusesAreProviderFailuresThatNeverEchoTheKey() {
    for (int code : new int[] {401, 429, 500}) {
      status = code;
      reply = "{\"error\":\"bad key " + KEY + "\"}";
      assertThatThrownBy(() -> new OpenAiCompatibleClient(mapper).complete(target("openai-compatible", "/v1"), "s", "u", SCHEMA))
          .isInstanceOf(ProviderException.class).hasMessageNotContaining(KEY).hasMessageContaining(String.valueOf(code));
    }
  }

  @Test
  void redirectsAreNeverFollowed() {
    status = 302;
    redirectTo = "http://169.254.169.254/latest/meta-data";

    assertThatThrownBy(() -> new OpenAiCompatibleClient(mapper).complete(target("openai-compatible", "/v1"), "s", "u", SCHEMA))
        .isInstanceOf(ProviderException.class);
    assertThat(path.get()).isEqualTo("/v1/chat/completions"); // only the configured host was ever contacted
  }

  @Test
  void aNonLoopbackEndpointIsRefusedBeforeAnyRequest() {
    Target remote = new Target("id", "local", "openai-compatible", "http://10.0.0.5:11434/v1", "m", null, 100, 10);

    assertThatThrownBy(() -> new OpenAiCompatibleClient(mapper).complete(remote, "s", "u", SCHEMA))
        .isInstanceOf(EndpointGuard.EndpointRejected.class);
  }

  @Test
  void targetToStringNeverIncludesTheKey() {
    assertThat(target("anthropic", "").toString()).doesNotContain(KEY);
  }
}
