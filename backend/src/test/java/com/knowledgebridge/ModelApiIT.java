package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.web.UnavailableException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ModelApiIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String KEY = "fake-test-credential-value-not-real";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired ModelService models;
  @MockitoBean LlmRouter router;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"user@test.local", "Member", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(PASSWORD)).param("r", u[2]).update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private static String body(String name, String endpoint, String hosting, String extra) {
    return "{\"provider\":\"openai\",\"purpose\":\"generation\",\"name\":\"" + name + "\",\"providerModel\":\"gpt-test\","
        + "\"enabled\":true,\"availableToUsers\":true,\"temperature\":0,\"maxOutputTokens\":1000,\"hosting\":\"" + hosting
        + "\",\"protocol\":\"openai-compatible\",\"endpoint\":\"" + endpoint + "\"" + extra + "}";
  }

  private JsonNode create(MockHttpSession admin, String json) throws Exception {
    return mapper.readTree(mvc.perform(post("/api/admin/models").session(admin).with(csrf()).contentType("application/json")
        .content(json)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
  }

  private String publicModel(MockHttpSession admin, String name) throws Exception {
    return create(admin, body(name, "https://8.8.8.8/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"" + KEY + "\"")).path("id").asText();
  }

  @Test
  void theKeyIsEncryptedAtRestAndNeverReturned() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String json = mvc.perform(post("/api/admin/models").session(admin).with(csrf()).contentType("application/json")
            .content(body("Primary", "https://8.8.8.8/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"" + KEY + "\"")))
        .andExpect(status().isCreated()).andExpect(jsonPath("$.credentialConfigured").value(true))
        .andReturn().getResponse().getContentAsString();
    String id = mapper.readTree(json).path("id").asText();

    assertThat(json).doesNotContain(KEY).doesNotContain("apiKey");
    String list = mvc.perform(get("/api/admin/models").session(admin)).andReturn().getResponse().getContentAsString();
    assertThat(list).doesNotContain(KEY).doesNotContain("api_key");
    byte[] stored = jdbc.sql("SELECT api_key_enc FROM models WHERE id = :id").param("id", UUID.fromString(id))
        .query((rs, i) -> rs.getBytes(1)).single();
    assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain(KEY);
    assertThat(stored.length).isGreaterThan(KEY.length());
  }

  @Test
  void removedModelsWaitInTrashUntilRestoredOrDeletedAndTheMenuOrderCanBeSet() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String first = publicModel(admin, "First");
    String second = publicModel(admin, "Second");
    mvc.perform(put("/api/admin/models/order").session(admin).with(csrf()).contentType("application/json")
        .content("{\"ids\":[\"" + second + "\",\"" + first + "\"]}")).andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value(second));
    mvc.perform(put("/api/admin/models/order").session(admin).with(csrf()).contentType("application/json")
        .content("{\"ids\":[\"" + second + "\"]}")).andExpect(status().isBadRequest());

    mvc.perform(delete("/api/admin/models/" + first).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/admin/models").session(admin)).andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get("/api/admin/models/trash").session(admin)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].id").value(first));
    mvc.perform(post("/api/admin/models/" + first + "/restore").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/admin/models").session(admin)).andExpect(jsonPath("$.length()").value(2));
    mvc.perform(delete("/api/admin/models/" + first).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/admin/models/" + second + "/permanent").session(admin).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(delete("/api/admin/models/" + first + "/permanent").session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/admin/models/trash").session(admin)).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void usersCannotUseAdminModelRoutesButSeeTheEnabledCatalog() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String visible = publicModel(admin, "Visible");
    String hidden = create(admin, body("Admins only", "https://8.8.8.8/v1", "api",
        ",\"availableToUsers\":false,\"authentication\":\"api-key\",\"apiKey\":\"k-1\"")).path("id").asText();
    String disabled = publicModel(admin, "Disabled");
    mvc.perform(put("/api/admin/models/" + disabled + "/enabled").session(admin).with(csrf()).contentType("application/json")
        .content("{\"enabled\":false}")).andExpect(status().isOk());

    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/admin/models").session(user)).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/models").session(user).with(csrf()).contentType("application/json").content("{}")).andExpect(status().isForbidden());
    mvc.perform(delete("/api/admin/models/" + visible).session(user).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(get("/api/models").session(user)).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(visible));
    mvc.perform(get("/api/models").session(admin)).andExpect(jsonPath("$.length()").value(2));
    assertThat(hidden).isNotEqualTo(visible);
  }

  @Test
  void unsafeOrUnsupportedConfigurationIsRejected() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String[] bad = {
        body("http", "http://8.8.8.8/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"k\""),
        body("loopback", "https://127.0.0.1/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"k\""),
        body("metadata", "https://169.254.169.254/latest", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"k\""),
        body("private", "https://10.0.0.8/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"k\""),
        body("lan-local", "http://10.0.0.8:11434", "local", ",\"authentication\":\"none\""),
        body("creds", "https://u:p@8.8.8.8/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"k\""),
        body("nokey", "https://8.8.8.8/v1", "api", ",\"authentication\":\"api-key\""),
        body("keywithnone", "http://127.0.0.1:11434", "local", ",\"authentication\":\"none\",\"apiKey\":\"k\""),
        body("embedding", "https://8.8.8.8/v1", "api", ",\"purpose\":\"embedding\",\"apiKey\":\"k\""),
        body("custom", "https://8.8.8.8/v1", "api", ",\"apiKey\":\"k\"").replace("openai-compatible", "custom"),
    };
    for (String json : bad) {
      mvc.perform(post("/api/admin/models").session(admin).with(csrf()).contentType("application/json").content(json))
          .andExpect(status().isBadRequest());
    }
    assertThat(models.list()).isEmpty();
  }

  @Test
  void aLocalLoopbackModelNeedsNoKey() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    create(admin, body("Ollama", "http://127.0.0.1:11434/v1", "local", ",\"authentication\":\"none\",\"provider\":\"ollama\""));
    assertThat(models.list()).singleElement().extracting(ModelService.Managed::credentialConfigured).isEqualTo(false);
  }

  @Test
  void aStoredKeyCannotBeRedirectedToAnotherHostWithoutReEnteringIt() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = publicModel(admin, "Redirect");

    mvc.perform(put("/api/admin/models/" + id).session(admin).with(csrf()).contentType("application/json")
            .content(body("Redirect", "https://1.1.1.1/v1", "api", ",\"authentication\":\"api-key\"")))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("credential-required"));

    mvc.perform(put("/api/admin/models/" + id).session(admin).with(csrf()).contentType("application/json")
            .content(body("Renamed", "https://8.8.8.8/v1", "api", ",\"authentication\":\"api-key\"")))
        .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Renamed")).andExpect(jsonPath("$.credentialConfigured").value(true));

    mvc.perform(put("/api/admin/models/" + id).session(admin).with(csrf()).contentType("application/json")
            .content(body("Moved", "https://1.1.1.1/v1", "api", ",\"authentication\":\"api-key\",\"apiKey\":\"new-key\"")))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("untested"));
  }

  @Test
  void testConnectionUsesTheDecryptedKeyAndRecordsReadyOrFailed() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = publicModel(admin, "Probe");
    when(router.complete(any(), any(), any(), any())).thenReturn(new LlmClient.Completion("{\"ok\":true}", 1, 1));

    mvc.perform(post("/api/admin/models/" + id + "/test").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ready"));
    ArgumentCaptor<LlmClient.Target> target = ArgumentCaptor.forClass(LlmClient.Target.class);
    verify(router).complete(target.capture(), any(), any(), any());
    assertThat(target.getValue().apiKey()).isEqualTo(KEY);
    assertThat(target.getValue().toString()).doesNotContain(KEY);

    when(router.complete(any(), any(), any(), any())).thenThrow(new LlmClient.ProviderException("provider HTTP 401", null));
    mvc.perform(post("/api/admin/models/" + id + "/test").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("failed"));
  }

  @Test
  void aTamperedOrForeignCiphertextFailsClosedAsUnavailable() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = publicModel(admin, "Tamper");
    jdbc.sql("UPDATE models SET api_key_enc = set_byte(api_key_enc, 20, get_byte(api_key_enc, 20) # 1) WHERE id = :id")
        .param("id", UUID.fromString(id)).update();

    assertThatThrownBy(() -> models.resolve(id, true)).isInstanceOf(UnavailableException.class);
  }

  @Test
  void selectionHonoursEnabledAvailabilityAndTheDefault() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String first = publicModel(admin, "First");
    String second = publicModel(admin, "Second");
    mvc.perform(put("/api/admin/models/default-policy").session(admin).with(csrf()).contentType("application/json")
        .content("{\"strategy\":\"manual\",\"modelId\":\"" + second + "\",\"lookbackDays\":30,\"minimumSamples\":5,\"currency\":\"USD\"}"))
        .andExpect(status().isOk());

    assertThat(models.resolve(null, false).id().toString()).isEqualTo(second);
    assertThat(models.resolve(first, false).id().toString()).isEqualTo(first);
    mvc.perform(put("/api/admin/models/" + first + "/enabled").session(admin).with(csrf()).contentType("application/json")
        .content("{\"enabled\":false}")).andExpect(status().isOk());
    assertThatThrownBy(() -> models.resolve(first, false)).isInstanceOf(ModelService.Invalid.class);
    assertThatThrownBy(() -> models.resolve(UUID.randomUUID().toString(), false)).isInstanceOf(ModelService.Invalid.class);
    assertThatThrownBy(() -> models.resolve("not-a-uuid", false)).isInstanceOf(ModelService.Invalid.class);
  }

  @Test
  void defaultPolicyMustPointAtAUsableModelAndOnlyManualIsSupported() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = publicModel(admin, "Only");
    String policy = "{\"strategy\":\"%s\",\"modelId\":\"%s\",\"lookbackDays\":30,\"minimumSamples\":5,\"currency\":\"USD\"}";
    mvc.perform(put("/api/admin/models/default-policy").session(admin).with(csrf()).contentType("application/json")
        .content(policy.formatted("manual", UUID.randomUUID()))).andExpect(status().isBadRequest());
    mvc.perform(put("/api/admin/models/default-policy").session(admin).with(csrf()).contentType("application/json")
        .content(policy.formatted("cheapest", id))).andExpect(status().isBadRequest());
    mvc.perform(put("/api/admin/models/default-policy").session(admin).with(csrf()).contentType("application/json")
        .content(policy.formatted("manual", id))).andExpect(status().isOk());

    mvc.perform(delete("/api/admin/models/" + id).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/admin/models/default-policy").session(admin)).andExpect(jsonPath("$.modelId").doesNotExist());
  }

  @Test
  void synthesisWithAnUnavailableModelIdIsRejectedBeforeRetrieval() throws Exception {
    MockHttpSession user = login("user@test.local");
    mvc.perform(post("/api/query").session(user).with(csrf()).contentType("application/json")
            .content("{\"question\":\"anything\",\"mode\":\"synthesis\",\"modelId\":\"" + UUID.randomUUID() + "\"}"))
        .andExpect(status().isBadRequest());
  }
}
