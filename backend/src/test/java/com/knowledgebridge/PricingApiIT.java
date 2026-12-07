package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.models.OpenRouterCatalog;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Pricing validation and the comparison with OpenRouter's public list (the list itself is mocked). */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PricingApiIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final String MODEL = "anthropic/claude-haiku-5.5";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean OpenRouterCatalog catalog;

  @BeforeEach
  void seed() throws Exception {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"alice@test.local", "Alice", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(PASSWORD)).param("r", u[2]).update();
    }
    listed("0.0000001", "0.0000005");
  }

  private void listed(String prompt, String completion) throws Exception {
    JsonNode price = mapper.readTree("{\"prompt\":\"" + prompt + "\",\"completion\":\"" + completion + "\"}");
    when(catalog.prices()).thenReturn(Map.of(MODEL, price));
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private static String manual(double in, double out) {
    return "{\"mode\":\"manual\",\"currency\":\"USD\",\"inputPerMillion\":" + in + ",\"outputPerMillion\":" + out
        + ",\"source\":\"https://example.com/rates\",\"effectiveAt\":\"2026-10-01T00:00:00Z\"}";
  }

  private static String model(String provider, String pricing) {
    return "{\"provider\":\"" + provider + "\",\"purpose\":\"generation\",\"name\":\"M\",\"providerModel\":\"" + MODEL
        + "\",\"enabled\":true,\"availableToUsers\":true,\"temperature\":0,\"maxOutputTokens\":1000,\"hosting\":\"api\","
        + "\"protocol\":\"openai-compatible\",\"endpoint\":\"https://8.8.8.8/v1\",\"authentication\":\"api-key\",\"apiKey\":\"k\""
        + (pricing == null ? "" : ",\"pricing\":" + pricing) + "}";
  }

  private String create(MockHttpSession admin, String provider, String pricing) throws Exception {
    return mapper.readTree(mvc.perform(post("/api/admin/models").session(admin).with(csrf()).contentType(JSON).content(model(provider, pricing)))
        .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id").asText();
  }

  @Test
  void validPricingIsKeptAndEveryMalformedShapeIsRejected() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(post("/api/admin/models").session(admin).with(csrf()).contentType(JSON).content(model("openrouter", manual(0.1, 0.5))))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.pricing.mode").value("manual"))
        .andExpect(jsonPath("$.pricing.inputPerMillion").value(0.1)).andExpect(jsonPath("$.pricing.source").value("https://example.com/rates"));

    String valid = manual(1, 2);
    String[] bad = {
        valid.replace("\"inputPerMillion\":1.0", "\"inputPerMillion\":-1"), valid.replace("USD", "usd"),
        valid.replace("https://example.com/rates", "http://example.com/rates"), valid.replace("/rates", "/rates?key=secret"),
        valid.replace("https://", "https://user:pw@"),
        valid.replace("2026-10-01T00:00:00Z", "yesterday"), valid.replace("\"inputPerMillion\":1.0", "\"inputPerMillion\":\"1\""),
        valid.replace("\"inputPerMillion\":1.0", "\"inputPerMillion\":2000000"), "{\"mode\":\"discount\"}",
    };
    for (String pricing : bad) {
      mvc.perform(post("/api/admin/models").session(admin).with(csrf()).contentType(JSON).content(model("openrouter", pricing)))
          .andExpect(status().isBadRequest());
    }
  }

  @Test
  void matchingRatesAreReportedAsMatchedAndRaiseNoAlert() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = create(admin, "openrouter", manual(0.1, 0.5));
    mvc.perform(post("/api/admin/models/" + id + "/pricing-check").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("matched")).andExpect(jsonPath("$.modelId").value(id))
        .andExpect(jsonPath("$.detectedPricing").doesNotExist());
    mvc.perform(get("/api/admin/models/pricing-alerts").session(admin)).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void changedRatesRaiseAnAlertWithTheDetectedPrice() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = create(admin, "openrouter", manual(0.2, 0.5));
    mvc.perform(post("/api/admin/models/" + id + "/pricing-check").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("changed"))
        .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("USD 0.1 input")))
        .andExpect(jsonPath("$.detectedPricing.mode").value("manual")).andExpect(jsonPath("$.detectedPricing.currency").value("USD"))
        .andExpect(jsonPath("$.detectedPricing.inputPerMillion").value(0.1)).andExpect(jsonPath("$.detectedPricing.outputPerMillion").value(0.5))
        .andExpect(jsonPath("$.detectedPricing.source").value("https://openrouter.ai/api/v1/models"));
    mvc.perform(get("/api/admin/models/pricing-alerts").session(admin)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].modelId").value(id)).andExpect(jsonPath("$[0].status").value("changed"));
    // The check never edits the configured rates.
    mvc.perform(get("/api/admin/models").session(admin)).andExpect(jsonPath("$[0].pricing.inputPerMillion").value(0.2));
  }

  @Test
  void anUnpricedOpenRouterModelTakesThePublishedPriceByItself() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = create(admin, "openrouter", null);
    // The published rates are filled in the background after saving; the check then finds them matching.
    String status = "";
    for (int attempt = 0; attempt < 50 && !"matched".equals(status); attempt++) {
      if (attempt > 0) Thread.sleep(100);
      status = com.jayway.jsonpath.JsonPath.read(mvc.perform(post("/api/admin/models/" + id + "/pricing-check").session(admin).with(csrf()))
          .andReturn().getResponse().getContentAsString(), "$.status");
    }
    assertThat(status).isEqualTo("matched");
  }

  @Test
  void aFreeListingMatchesFreeAndDiffersFromPaidRates() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    listed("0", "0");
    String free = create(admin, "openrouter", "{\"mode\":\"free\"}");
    mvc.perform(post("/api/admin/models/" + free + "/pricing-check").session(admin).with(csrf())).andExpect(jsonPath("$.status").value("matched"));
    String paid = create(admin, "openrouter", manual(1, 1));
    mvc.perform(post("/api/admin/models/" + paid + "/pricing-check").session(admin).with(csrf()))
        .andExpect(jsonPath("$.status").value("changed")).andExpect(jsonPath("$.detectedPricing.mode").value("free"));
  }

  @Test
  void modelsThatCannotBeComparedReportUnavailableInsteadOfGuessing() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String other = create(admin, "openai", manual(1, 1));
    mvc.perform(post("/api/admin/models/" + other + "/pricing-check").session(admin).with(csrf()))
        .andExpect(jsonPath("$.status").value("unavailable")).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("No public price list")));

    String router = create(admin, "openrouter", manual(1, 1));
    when(catalog.prices()).thenReturn(Map.of());
    mvc.perform(post("/api/admin/models/" + router + "/pricing-check").session(admin).with(csrf()))
        .andExpect(jsonPath("$.status").value("unavailable")).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("no model with the identifier")));

    when(catalog.prices()).thenReturn(null);
    mvc.perform(post("/api/admin/models/" + router + "/pricing-check").session(admin).with(csrf()))
        .andExpect(jsonPath("$.status").value("unavailable")).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("could not be reached")));

    listed("-1", "-1");
    mvc.perform(post("/api/admin/models/" + router + "/pricing-check").session(admin).with(csrf()))
        .andExpect(jsonPath("$.status").value("unavailable")).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("variable pricing")));
    mvc.perform(get("/api/admin/models/pricing-alerts").session(admin)).andExpect(jsonPath("$.length()").value(2));
  }

  @Test
  void onlyAdminsCanCheckPricesAndUnknownModelsAre404() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    MockHttpSession alice = login("alice@test.local");
    String id = create(admin, "openrouter", null);
    mvc.perform(post("/api/admin/models/" + id + "/pricing-check").session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/models/pricing-alerts").session(alice)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/models/" + UUID.randomUUID() + "/pricing-check").session(admin).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(post("/api/admin/models/" + id + "/pricing-check").session(admin).with(csrf())).andExpect(status().isOk());
    assertThat(jdbc.sql("SELECT action FROM audit_log WHERE action = 'model.pricing-check'").query(String.class).list()).hasSize(1);
  }
}
