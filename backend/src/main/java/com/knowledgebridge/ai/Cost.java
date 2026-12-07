package com.knowledgebridge.ai;

import tools.jackson.databind.JsonNode;

/** What one request cost, with how that figure was obtained. Never invented: no source of price means no Cost. */
public record Cost(double amount, String currency, String kind, String provenance, String source, String effectiveAt,
    Double inputAmount, Double outputAmount) {

  private static final double MILLION = 1_000_000.0;

  /**
   * Measured when the provider reported a charge; otherwise estimated from the model's configured rates
   * (cached prompt tokens use the cached rate when one is set); null when the model has no pricing.
   */
  public static Cost of(JsonNode pricing, LlmClient.Completion completion) {
    if (completion.cost() != null) {
      // The receipt gives one total; the configured rates, when known, say how much of it was input and how much output.
      Cost rated = estimate(pricing, completion);
      double charged = completion.cost();
      Double input = rated == null || rated.amount() <= 0 ? null : charged * rated.inputAmount() / rated.amount();
      return new Cost(charged, "USD", "measured", "provider-receipt", null, null, input, input == null ? null : charged - input);
    }
    return estimate(pricing, completion);
  }

  private static Cost estimate(JsonNode pricing, LlmClient.Completion completion) {
    if (pricing == null) return null;
    String mode = pricing.path("mode").asText("");
    String source = pricing.path("source").asText(null);
    String effective = pricing.path("effectiveAt").asText(null);
    if ("free".equals(mode)) {
      return new Cost(0, "USD", "estimated", "official-rate-card", source, effective, 0.0, 0.0);
    }
    if (!"manual".equals(mode)) return null;
    double in = pricing.path("inputPerMillion").asDouble();
    double out = pricing.path("outputPerMillion").asDouble();
    double cachedRate = pricing.has("cachedInputPerMillion") ? pricing.path("cachedInputPerMillion").asDouble() : in;
    int cached = Math.max(0, Math.min(completion.cachedTokens(), completion.promptTokens()));
    double input = ((completion.promptTokens() - cached) * in + cached * cachedRate) / MILLION;
    double output = completion.completionTokens() * out / MILLION;
    return new Cost(input + output, pricing.path("currency").asText("USD"), "estimated", "official-rate-card", source, effective, input, output);
  }
}
