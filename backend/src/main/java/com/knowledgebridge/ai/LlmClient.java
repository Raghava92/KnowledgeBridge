package com.knowledgebridge.ai;

import java.util.Map;

/** One structured completion against a configured model. Implementations never log keys or request bodies. */
public interface LlmClient {
  /** What a call needs; the key is plaintext only for the duration of the call. */
  record Target(String modelId, String hosting, String protocol, String endpoint, String providerModel, String apiKey,
      int maxOutputTokens, int timeoutSeconds) {
    @Override
    public String toString() {
      return "Target[" + modelId + ", " + protocol + "]"; // never include the key
    }
  }

  /** {@code cost} is the provider-reported charge in USD when the provider supplies one (OpenRouter does), else null. */
  record Completion(String content, int promptTokens, int completionTokens, Double cost, int cachedTokens, int totalTokens) {
    public Completion(String content, int promptTokens, int completionTokens, Double cost, int cachedTokens) {
      this(content, promptTokens, completionTokens, cost, cachedTokens, 0);
    }

    public Completion(String content, int promptTokens, int completionTokens) {
      this(content, promptTokens, completionTokens, null, 0, 0);
    }
  }

  /** Transport, authentication, rate-limit or server failure: reported to users as "unavailable". */
  class ProviderException extends RuntimeException {
    public ProviderException(String message, Throwable cause) {
      super(message, cause);
    }
  }

  Completion complete(Target target, String system, String user, Map<String, Object> schema);
}
