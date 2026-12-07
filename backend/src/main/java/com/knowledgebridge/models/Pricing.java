package com.knowledgebridge.models;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.regex.Pattern;

/**
 * Server-side twin of the frontend modelPricingSchema. Prices drive cost figures, so they are validated here instead
 * of being stored as whatever the browser sent: rates are finite and non-negative, the currency is a three-letter
 * code, and a rate card source is a credential-free https URL.
 */
final class Pricing {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final Pattern CURRENCY = Pattern.compile("^[A-Z]{3}$");
  private static final double MAX_RATE = 1_000_000;

  private Pricing() {}

  /** Returns the canonical JSON string, or throws {@link ModelService.Invalid}. */
  static String normalize(JsonNode input) {
    ObjectNode out = MAPPER.createObjectNode();
    String mode = input.path("mode").asText("");
    switch (mode) {
      case "unknown" -> out.put("mode", "unknown");
      case "free" -> {
        out.put("mode", "free");
        if (input.hasNonNull("source")) out.put("source", source(input.get("source")));
        if (input.hasNonNull("effectiveAt")) out.put("effectiveAt", instant(input.get("effectiveAt")));
      }
      case "manual" -> {
        out.put("mode", "manual");
        String currency = input.path("currency").asText("");
        if (!CURRENCY.matcher(currency).matches()) throw invalid();
        out.put("currency", currency);
        out.put("inputPerMillion", rate(input.get("inputPerMillion")));
        out.put("outputPerMillion", rate(input.get("outputPerMillion")));
        if (input.hasNonNull("cachedInputPerMillion")) out.put("cachedInputPerMillion", rate(input.get("cachedInputPerMillion")));
        if (input.hasNonNull("source") && !input.get("source").asText().isBlank()) out.put("source", source(input.get("source")));
        if (input.hasNonNull("effectiveAt") && !input.get("effectiveAt").asText().isBlank()) {
          out.put("effectiveAt", instant(input.get("effectiveAt")));
        }
      }
      default -> throw invalid();
    }
    return out.toString();
  }

  private static ModelService.Invalid invalid() {
    return new ModelService.Invalid("validation", "pricing");
  }

  private static double rate(JsonNode node) {
    if (node == null || !node.isNumber()) throw invalid();
    double value = node.asDouble();
    if (!Double.isFinite(value) || value < 0 || value > MAX_RATE) throw invalid();
    return value;
  }

  private static String source(JsonNode node) {
    if (node == null || !node.isTextual() || node.asText().length() > 500) throw invalid();
    try {
      URI uri = URI.create(node.asText().strip());
      if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
          || uri.getRawQuery() != null || uri.getRawFragment() != null) throw invalid();
      return uri.toString();
    } catch (IllegalArgumentException e) {
      throw invalid();
    }
  }

  private static String instant(JsonNode node) {
    if (node == null || !node.isTextual()) throw invalid();
    try {
      OffsetDateTime.parse(node.asText());
      return node.asText();
    } catch (DateTimeParseException e) {
      throw invalid();
    }
  }
}
