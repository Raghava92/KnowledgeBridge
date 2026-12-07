package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.MutableClock;
import com.knowledgebridge.TestDb;
import java.util.Base64;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** A passkey is a second factor after the password, built with real WebAuthn cryptography; it is not a sign-in method of its own. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@TestPropertySource(properties = "KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=")
class PasskeySecondFactorIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final String RP = "localhost";
  private static final String ORIGIN = "http://localhost:5173";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('alice@test.local','Alice',:p,'USER')")
        .param("p", encoder.encode(PASSWORD)).update();
  }

  private JsonNode json(MvcResult result) throws Exception {
    return mapper.readTree(result.getResponse().getContentAsString());
  }

  private MvcResult begin(MockHttpSession session, String body) throws Exception {
    var request = post("/api/security/begin").with(csrf()).contentType(JSON).content(body);
    if (session != null) request.session(session);
    return mvc.perform(request).andReturn();
  }

  private MvcResult advance(MockHttpSession session, String flow, String proof) throws Exception {
    var request = post("/api/security/flows/" + flow + "/advance").with(csrf()).contentType(JSON).content(proof);
    if (session != null) request.session(session);
    return mvc.perform(request).andReturn();
  }

  private static byte[] challenge(JsonNode step) {
    return Base64.getUrlDecoder().decode(step.path("options").path("challenge").asText());
  }

  private static String b64(byte[] bytes) {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  private MockHttpSession addPasskey(FakeAuthenticator manager) throws Exception {
    MockHttpSession alice = (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"alice@test.local\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isOk())
        .andReturn().getRequest().getSession(false);
    String revision = json(mvc.perform(get("/api/security/profile").session(alice)).andReturn()).path("revision").asText();
    String flow = json(begin(alice, "{\"action\":\"register-passkey\",\"revision\":\"" + revision + "\",\"name\":\"Bitwarden\",\"storage\":\"synced\"}")).path("flowId").asText();
    JsonNode creation = json(advance(alice, flow, "{\"kind\":\"password\",\"value\":\"" + PASSWORD + "\"}"));
    assertThat(creation.path("step").asText()).isEqualTo("register-passkey");
    var message = manager.register(challenge(creation));
    String id = b64(message.credentialId());
    JsonNode done = json(advance(alice, flow, "{\"kind\":\"credential\",\"id\":\"" + id + "\",\"rawId\":\"" + id + "\",\"type\":\"public-key\",\"clientDataJSON\":\""
        + b64(message.clientDataJson()) + "\",\"attestationObject\":\"" + b64(message.attestationObject()) + "\"}"));
    assertThat(done.path("result").asText()).isEqualTo("updated");
    return alice;
  }

  private String assertionProof(FakeAuthenticator manager, byte[] challenge) throws Exception {
    var assertion = manager.sign(challenge);
    String id = b64(manager.credentialId);
    return "{\"kind\":\"credential\",\"id\":\"" + id + "\",\"rawId\":\"" + id + "\",\"type\":\"public-key\",\"clientDataJSON\":\"" + b64(assertion.clientDataJson())
        + "\",\"authenticatorData\":\"" + b64(assertion.authenticatorData()) + "\",\"signature\":\"" + b64(assertion.signature()) + "\"}";
  }

  @Test
  void aPasskeyIsAskedForAfterThePasswordAndOpensTheSession() throws Exception {
    FakeAuthenticator manager = new FakeAuthenticator(RP, ORIGIN);
    addPasskey(manager);

    JsonNode second = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}"));
    assertThat(second.path("step").asText()).isEqualTo("passkey");
    assertThat(second.path("options").path("allowCredentials").size()).isEqualTo(1);

    // A signature over another challenge is refused and counted as a wrong passkey.
    MvcResult wrong = advance(null, second.path("flowId").asText(), assertionProof(manager, new byte[32]));
    assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
    assertThat(json(wrong).path("proof").asText()).isEqualTo("passkey");

    JsonNode again = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}"));
    MvcResult ok = advance(null, again.path("flowId").asText(), assertionProof(manager, challenge(again)));
    assertThat(json(ok).path("result").asText()).isEqualTo("signed-in");
    MockHttpSession session = (MockHttpSession) ok.getRequest().getSession(false);
    mvc.perform(get("/api/session").session(session)).andExpect(status().isOk()).andExpect(jsonPath("$.restriction").doesNotExist());
  }

  @Test
  void passkeyIsNoLongerASignInMethod() throws Exception {
    mvc.perform(get("/api/security/public")).andExpect(jsonPath("$.methods.length()").value(2)).andExpect(jsonPath("$.methods[0]").value("password"))
        .andExpect(jsonPath("$.methods[1]").value("email-code"));
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"passkey\"}").getResponse().getStatus()).isEqualTo(400);
  }

  @Test
  void aChangeCanBeConfirmedWithAPasskeyAsTheSecondFactor() throws Exception {
    FakeAuthenticator manager = new FakeAuthenticator(RP, ORIGIN);
    MockHttpSession alice = addPasskey(manager);
    String revision = json(mvc.perform(get("/api/security/profile").session(alice)).andReturn()).path("revision").asText();
    JsonNode started = json(begin(alice, "{\"action\":\"backup-codes\",\"revision\":\"" + revision + "\"}"));
    JsonNode second = json(advance(alice, started.path("flowId").asText(), "{\"kind\":\"password\",\"value\":\"" + PASSWORD + "\"}"));
    assertThat(second.path("step").asText()).isEqualTo("passkey");
    JsonNode done = json(advance(alice, started.path("flowId").asText(), assertionProof(manager, challenge(second))));
    assertThat(done.path("result").asText()).isEqualTo("updated");
    assertThat(done.path("backupCodes").size()).isEqualTo(10);
  }
}
