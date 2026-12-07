package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/** What the Analytics report says about money: stored with each request, never invented, never mixed across currencies. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class UsageCostIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  long userId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('admin@test.local','Admin',:p,'ADMIN')")
        .param("p", encoder.encode(PASSWORD)).update();
    userId = jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('alice@test.local','Alice',:p,'USER') RETURNING id")
        .param("p", encoder.encode(PASSWORD)).query(Long.class).single();
  }

  private MockHttpSession admin() throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"admin@test.local\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private void event(String kind, int prompt, int completion, Integer cached, String amount, String currency, String costKind, String provenance) {
    jdbc.sql("""
        INSERT INTO usage_events(user_id, kind, model, model_name, provider, prompt_tokens, completion_tokens, cached_tokens, latency_ms,
          outcome, cost_amount, cost_currency, cost_kind, cost_provenance, pricing_source, cost_input, cost_output)
        VALUES (:u, :k, NULL, 'Snapshot model', 'openrouter', :p, :c, :cached, 800, 'answer', CAST(:a AS numeric), :cur, :ck, :cp,
                CASE WHEN :cp = 'official-rate-card' THEN 'https://example.com/rates' END,
                CASE WHEN :ck = 'estimated' THEN 0.0004 END, CASE WHEN :ck = 'estimated' THEN 0.0002 END)""")
        .param("u", userId).param("k", kind).param("p", prompt).param("c", completion).param("cached", cached)
        .param("a", amount).param("cur", currency).param("ck", costKind).param("cp", provenance).update();
  }

  private JsonNode report() throws Exception {
    return mapper.readTree(mvc.perform(get("/api/usage").session(admin())).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  }

  private static JsonNode requestWhere(JsonNode report, String field, String value) {
    for (JsonNode r : report.path("requests")) if (value.equals(r.path(field).asText(null))) return r;
    throw new AssertionError("no request with " + field + "=" + value);
  }

  @Test
  void theProvidersOwnTotalIsShownWhenItIsLargerThanInputPlusOutput() throws Exception {
    // Hidden reasoning is billed in the provider's total but not in completion_tokens (Gemini's compatibility layer).
    jdbc.sql("INSERT INTO usage_events(user_id, kind, model_name, prompt_tokens, completion_tokens, total_tokens, latency_ms, outcome) VALUES (:u, 'synthesis', 'Thinker', 100, 20, 175, 500, 'answer')")
        .param("u", userId).update();
    jdbc.sql("INSERT INTO usage_events(user_id, kind, model_name, prompt_tokens, completion_tokens, latency_ms, outcome) VALUES (:u, 'synthesis', 'Plain', 100, 20, 500, 'answer')")
        .param("u", userId).update();
    JsonNode report = report();
    assertThat(requestWhere(report, "modelName", "Thinker").path("totalTokens").asLong()).isEqualTo(175);
    assertThat(requestWhere(report, "modelName", "Plain").path("totalTokens").asLong()).isEqualTo(120);
  }

  @Test
  void measuredAndEstimatedCostsAreReportedWithTheirOrigin() throws Exception {
    event("synthesis", 1000, 100, 200, "0.000450", "USD", "measured", "provider-receipt");
    event("synthesis", 500, 50, null, "0.0006", "USD", "estimated", "official-rate-card");

    JsonNode report = report();
    JsonNode measured = requestWhere(report, "operation", "synthesis").path("cost");
    assertThat(report.path("requests")).hasSize(2);
    JsonNode first = null;
    JsonNode second = null;
    for (JsonNode r : report.path("requests")) {
      if ("measured".equals(r.path("cost").path("kind").asText())) first = r; else second = r;
    }
    assertThat(measured.isObject()).isTrue();
    assertThat(first.path("cost").path("amount").asDouble()).isEqualTo(0.00045);
    assertThat(first.path("cost").path("currency").asText()).isEqualTo("USD");
    assertThat(first.path("cost").path("provenance").asText()).isEqualTo("provider-receipt");
    assertThat(first.path("cachedInputTokens").asLong()).isEqualTo(200);
    assertThat(first.path("totalTokens").asLong()).isEqualTo(1100);
    assertThat(second.path("cost").path("kind").asText()).isEqualTo("estimated");
    assertThat(second.path("cost").path("pricingSource").asText()).isEqualTo("https://example.com/rates");
    assertThat(second.path("cost").path("inputAmount").asDouble()).isEqualTo(0.0004);
    assertThat(second.path("modelName").asText()).isEqualTo("Snapshot model");
    assertThat(second.path("provider").asText()).isEqualTo("openrouter");
    assertThat(second.path("cachedInputTokens").isNull()).isTrue();
  }

  @Test
  void rowsAddCostOnlyWithinOneCurrency() throws Exception {
    event("synthesis", 10, 10, null, "0.5", "USD", "measured", "provider-receipt");
    event("synthesis", 10, 10, null, "0.25", "USD", "measured", "provider-receipt");
    event("search", 0, 0, null, null, null, null, null);
    JsonNode rows = report().path("rows");
    JsonNode synthesis = null;
    JsonNode search = null;
    for (JsonNode row : rows) {
      if ("synthesis".equals(row.path("operation").asText())) synthesis = row; else search = row;
    }
    assertThat(synthesis.path("estimatedCost").path("amount").asDouble()).isEqualTo(0.75);
    assertThat(synthesis.path("estimatedCost").path("currency").asText()).isEqualTo("USD");
    assertThat(search.path("estimatedCost").isNull()).isTrue();

    event("synthesis", 10, 10, null, "2", "EUR", "estimated", "official-rate-card");
    for (JsonNode row : report().path("rows")) {
      if ("synthesis".equals(row.path("operation").asText())) assertThat(row.path("estimatedCost").isNull()).isTrue();
    }
  }

  @Test
  void requestsWithoutAnyPriceCarryNoCostAtAll() throws Exception {
    event("synthesis", 100, 10, null, null, null, null, null);
    JsonNode request = report().path("requests").get(0);
    assertThat(request.path("cost").isNull()).isTrue();
    assertThat(request.path("totalTokens").asLong()).isEqualTo(110);
  }

  @Test
  void cachedTokensNeverExceedThePrompt() throws Exception {
    event("synthesis", 100, 10, 5000, "0.1", "USD", "measured", "provider-receipt");
    assertThat(report().path("requests").get(0).path("cachedInputTokens").asLong()).isEqualTo(100);
  }

  @Test
  void theModelNameSurvivesDeletingTheModel() throws Exception {
    event("synthesis", 100, 10, null, "0.1", "USD", "measured", "provider-receipt");
    assertThat(report().path("requests").get(0).path("modelName").asText()).isEqualTo("Snapshot model");
  }
}
