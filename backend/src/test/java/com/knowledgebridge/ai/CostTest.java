package com.knowledgebridge.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient.Completion;
import org.junit.jupiter.api.Test;

class CostTest {
  private final ObjectMapper mapper = new ObjectMapper();

  private JsonNode pricing(String json) throws Exception {
    return mapper.readTree(json);
  }

  private static final String MANUAL = "{\"mode\":\"manual\",\"currency\":\"EUR\",\"inputPerMillion\":2,\"outputPerMillion\":10,"
      + "\"source\":\"https://example.com/prices\",\"effectiveAt\":\"2026-01-01T00:00:00Z\"}";

  @Test
  void aProviderReportedChargeIsMeasuredAndWinsOverConfiguredRates() throws Exception {
    Cost cost = Cost.of(pricing(MANUAL), new Completion("x", 1000, 100, 0.00042, 0));
    assertThat(cost.kind()).isEqualTo("measured");
    assertThat(cost.provenance()).isEqualTo("provider-receipt");
    assertThat(cost.currency()).isEqualTo("USD");
    assertThat(cost.amount()).isEqualTo(0.00042);
    // The receipt total is split by the configured rates, so input and output still add up to what was charged.
    assertThat(cost.inputAmount()).isNotNull();
    assertThat(cost.inputAmount() + cost.outputAmount()).isCloseTo(0.00042, org.assertj.core.data.Offset.offset(1e-12));
  }

  @Test
  void manualRatesGiveAnEstimateWithItsSource() throws Exception {
    Cost cost = Cost.of(pricing(MANUAL), new Completion("x", 1_000_000, 500_000, null, 0));
    assertThat(cost.kind()).isEqualTo("estimated");
    assertThat(cost.currency()).isEqualTo("EUR");
    assertThat(cost.inputAmount()).isCloseTo(2.0, within(1e-9));
    assertThat(cost.outputAmount()).isCloseTo(5.0, within(1e-9));
    assertThat(cost.amount()).isCloseTo(7.0, within(1e-9));
    assertThat(cost.source()).isEqualTo("https://example.com/prices");
    assertThat(cost.effectiveAt()).isEqualTo("2026-01-01T00:00:00Z");
  }

  @Test
  void cachedPromptTokensUseTheCachedRateWhenOneIsConfigured() throws Exception {
    String withCache = MANUAL.replace("\"outputPerMillion\":10,", "\"outputPerMillion\":10,\"cachedInputPerMillion\":0.5,");
    Cost cost = Cost.of(pricing(withCache), new Completion("x", 1_000_000, 0, null, 600_000));
    assertThat(cost.inputAmount()).isCloseTo(0.4 * 2.0 + 0.6 * 0.5, within(1e-9));
  }

  @Test
  void cachedTokensNeverExceedThePromptOrFallBackToThePlainRate() throws Exception {
    Cost cost = Cost.of(pricing(MANUAL), new Completion("x", 100, 0, null, 5000));
    assertThat(cost.inputAmount()).isCloseTo(100 * 2.0 / 1_000_000, within(1e-12));
  }

  @Test
  void freeModelsCostNothingAndUnknownPricingHasNoCost() throws Exception {
    Cost free = Cost.of(pricing("{\"mode\":\"free\",\"source\":\"https://example.com/free\"}"), new Completion("x", 10, 10, null, 0));
    assertThat(free.amount()).isZero();
    assertThat(free.kind()).isEqualTo("estimated");
    assertThat(Cost.of(pricing("{\"mode\":\"unknown\"}"), new Completion("x", 10, 10, null, 0))).isNull();
    assertThat(Cost.of(null, new Completion("x", 10, 10, null, 0))).isNull();
  }
}
