package com.knowledgebridge.models;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.models.ModelRepository.Row;
import com.knowledgebridge.web.NotFoundException;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Compares a model's configured rates with the provider's public price list. Only OpenRouter publishes one, so other
 * providers report "unavailable" rather than a guess. A check never changes the configured rates; it records a
 * finding that an administrator reviews.
 */
@Service
public class PricingService {
  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  public record Check(String modelId, String checkedAt, String status, String message, JsonNode detectedPricing) {}

  private static final BigDecimal MILLION = BigDecimal.valueOf(1_000_000);
  private static final double TOLERANCE = 1e-6;

  private final ModelRepository models;
  private final OpenRouterCatalog catalog;
  private final JdbcClient jdbc;
  private final ObjectMapper mapper;

  public PricingService(ModelRepository models, OpenRouterCatalog catalog, JdbcClient jdbc, ObjectMapper mapper) {
    this.models = models;
    this.catalog = catalog;
    this.jdbc = jdbc;
    this.mapper = mapper;
  }

  private static boolean openRouter(Row row) {
    return "openrouter".equals(row.provider()) || (row.endpoint() != null && row.endpoint().contains("openrouter.ai"));
  }

  public Check verify(UUID id) {
    Row row = models.find(id).orElseThrow(NotFoundException::new);
    Check check = compute(row);
    jdbc.sql("""
        INSERT INTO pricing_checks(model_id, checked_at, status, message, detected)
        VALUES (:m, now(), :s, :msg, CAST(:d AS jsonb))
        ON CONFLICT (model_id) DO UPDATE SET checked_at = now(), status = EXCLUDED.status,
          message = EXCLUDED.message, detected = EXCLUDED.detected""")
        .param("m", id).param("s", check.status()).param("msg", check.message())
        .param("d", check.detectedPricing() == null ? null : check.detectedPricing().toString()).update();
    return check;
  }

  /** Findings that need a person: rates that no longer match, or models that cannot be checked. */
  public List<Check> alerts() {
    return jdbc.sql("""
        SELECT c.model_id, c.checked_at, c.status, c.message, c.detected::text
          FROM pricing_checks c JOIN models m ON m.id = c.model_id
         WHERE c.status <> 'matched' ORDER BY c.checked_at DESC""")
        .query((rs, i) -> new Check(rs.getObject(1, UUID.class).toString(), rs.getObject(2, OffsetDateTime.class).toInstant().toString(),
            rs.getString(3), rs.getString(4), parse(rs.getString(5)))).list();
  }

  private JsonNode parse(String json) {
    try {
      return json == null ? null : mapper.readTree(json);
    } catch (Exception e) {
      return null;
    }
  }

  /** Once a day, so price changes surface without anyone clicking, and models still without rates get them. */
  @Scheduled(initialDelay = 300_000, fixedDelay = 86_400_000)
  public void verifyOpenRouterModels() {
    for (Row row : models.list()) {
      if (!"generation".equals(row.purpose())) continue;
      fillMissing(row);
      if (openRouter(row)) verify(row.id());
    }
  }

  /**
   * Gives a model without rates its rates, in the background so saving stays fast: an OpenRouter model takes OpenRouter's
   * published price, a model running on this computer is free. Other providers publish no price list, so their rates stay
   * for an administrator to enter. Rates someone already entered are never replaced.
   */
  @org.springframework.scheduling.annotation.Async
  public void fillMissingLater(UUID id) {
    models.find(id).ifPresent(this::fillMissing);
  }

  void fillMissing(Row row) {
    if (row.pricingJson() != null && !row.pricingJson().isBlank()) return;
    JsonNode rates = null;
    if ("local".equals(row.hosting())) {
      rates = mapper.createObjectNode().put("mode", "free");
    } else if (openRouter(row)) {
      rates = compute(row).detectedPricing();
    }
    if (rates == null) return;
    jdbc.sql("UPDATE models SET pricing = CAST(:p AS jsonb) WHERE id = :id AND pricing IS NULL")
        .param("p", rates.toString()).param("id", row.id()).update();
  }

  private Check compute(Row row) {
    String id = row.id().toString();
    String now = Instant.now().toString();
    if (!openRouter(row)) return new Check(id, now, "unavailable", "No public price list exists for this provider; keep the rates in line with its pricing page.", null);
    Map<String, JsonNode> prices = catalog.prices();
    if (prices == null) return new Check(id, now, "unavailable", "OpenRouter's price list could not be reached. Try again later.", null);
    JsonNode listed = prices.get(row.providerModel());
    if (listed == null) return new Check(id, now, "unavailable", "OpenRouter's list has no model with the identifier " + row.providerModel() + ".", null);
    BigDecimal prompt = decimal(listed.path("prompt"));
    BigDecimal completion = decimal(listed.path("completion"));
    if (prompt == null || completion == null || prompt.signum() < 0 || completion.signum() < 0) {
      return new Check(id, now, "unavailable", "OpenRouter lists variable pricing for this model, so no single rate can be compared.", null);
    }
    BigDecimal cacheRead = decimal(listed.path("input_cache_read"));
    double in = prompt.multiply(MILLION).doubleValue();
    double out = completion.multiply(MILLION).doubleValue();
    Double cached = cacheRead == null || cacheRead.signum() < 0 ? null : cacheRead.multiply(MILLION).doubleValue();
    ObjectNode detected = mapper.createObjectNode();
    if (in == 0 && out == 0) {
      detected.put("mode", "free");
    } else {
      detected.put("mode", "manual").put("currency", "USD").put("inputPerMillion", in).put("outputPerMillion", out);
      if (cached != null) detected.put("cachedInputPerMillion", cached);
      detected.put("effectiveAt", now);
    }
    detected.put("source", OpenRouterCatalog.URL);
    String tier = listed.path("overrides").isArray() && !listed.path("overrides").isEmpty()
        ? " OpenRouter also lists higher rates for very long prompts; check those by hand." : "";

    JsonNode configured = parse(row.pricingJson());
    String mode = configured == null ? "" : configured.path("mode").asText("");
    boolean matches = ("free".equals(mode) && in == 0 && out == 0)
        || ("manual".equals(mode) && "USD".equals(configured.path("currency").asText())
            && close(configured.path("inputPerMillion").asDouble(), in) && close(configured.path("outputPerMillion").asDouble(), out));
    if (matches) return new Check(id, now, "matched", "The configured rates match OpenRouter's published price." + tier, null);
    String listedText = in == 0 && out == 0 ? "free" : "USD " + trim(in) + " input / " + trim(out) + " output per 1M tokens";
    String configuredText = "manual".equals(mode)
        ? configured.path("currency").asText() + " " + trim(configured.path("inputPerMillion").asDouble()) + " input / " + trim(configured.path("outputPerMillion").asDouble()) + " output per 1M tokens"
        : "free".equals(mode) ? "free" : "not configured";
    return new Check(id, now, "changed", "OpenRouter lists " + listedText + "; this model is configured as " + configuredText + "." + tier, detected);
  }

  private static boolean close(double a, double b) {
    return Math.abs(a - b) <= TOLERANCE * Math.max(1.0, Math.abs(b));
  }

  private static String trim(double value) {
    return BigDecimal.valueOf(value).setScale(6, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
  }

  private static BigDecimal decimal(JsonNode node) {
    if (node == null || node.isMissingNode() || node.isNull()) return null;
    try {
      return new BigDecimal(node.asText());
    } catch (NumberFormatException e) {
      return null;
    }
  }
}
