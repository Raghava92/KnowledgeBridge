package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.Totp;
import java.time.Duration;
import java.time.Instant;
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

/**
 * Authenticator-app enrolment and sign-in, preference rules, the legacy-login guard, policy and flow ownership. A real
 * passkey ceremony needs an authenticator, so only its server-side options and refusals are checked here.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@TestPropertySource(properties = "KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=")
class SigninSecurityIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired MutableClock clock;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    clock.set(Instant.parse("2026-10-21T12:00:05Z"));
    user("admin@test.local", "Admin", "ADMIN");
    user("alice@test.local", "Alice", "USER");
    user("bob@test.local", "Bob", "USER");
  }

  private void user(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).update();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isOk())
        .andReturn().getRequest().getSession(false);
  }

  private JsonNode json(MvcResult result) throws Exception {
    return mapper.readTree(result.getResponse().getContentAsString());
  }

  private MvcResult begin(MockHttpSession session, String body) throws Exception {
    var request = post("/api/security/begin").with(csrf()).contentType(JSON).content(body);
    if (session != null) request.session(session);
    return mvc.perform(request).andReturn();
  }

  private MvcResult advance(MockHttpSession session, String flowId, String proof) throws Exception {
    var request = post("/api/security/flows/" + flowId + "/advance").with(csrf()).contentType(JSON).content(proof);
    if (session != null) request.session(session);
    return mvc.perform(request).andReturn();
  }

  private String revision(MockHttpSession session) throws Exception {
    return json(mvc.perform(get("/api/security/profile").session(session)).andExpect(status().isOk()).andReturn()).path("revision").asText();
  }

  private static String password() {
    return "{\"kind\":\"password\",\"value\":\"" + PASSWORD + "\"}";
  }

  private static String code(String value) {
    return "{\"kind\":\"code\",\"value\":\"" + value + "\"}";
  }

  /** Runs a password-confirmed change that completes without a further step. */
  private void change(MockHttpSession session, String command) throws Exception {
    MvcResult started = begin(session, command);
    assertThat(started.getResponse().getStatus()).as(started.getResponse().getContentAsString()).isEqualTo(200);
    assertThat(drive(session, json(started)).path("result").asText()).isEqualTo("updated");
  }
  private final java.util.Map<MockHttpSession, byte[]> secrets = new java.util.IdentityHashMap<>();

  /** Answers whatever proofs a confirmed change asks for (the authenticator code moves the clock on one period first). */
  private JsonNode drive(MockHttpSession session, JsonNode first) throws Exception {
    JsonNode step = first;
    for (int i = 0; i < 4 && !"complete".equals(step.path("step").asText()); i++) {
      String flow = step.path("flowId").asText();
      String proof;
      if ("password".equals(step.path("step").asText())) proof = password();
      else if ("code".equals(step.path("step").asText()) && "totp".equals(step.path("method").asText())) {
        clock.advance(Duration.ofSeconds(30));
        proof = code(Totp.code(secrets.get(session), Totp.stepAt(clock.instant().getEpochSecond())));
      } else return step;
      step = json(advance(session, flow, proof));
    }
    return step;
  }


  private static byte[] base32Decode(String text) {
    String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    int buffer = 0;
    int bits = 0;
    for (char c : text.toCharArray()) {
      buffer = (buffer << 5) | alphabet.indexOf(c);
      bits += 5;
      if (bits >= 8) {
        out.write((buffer >> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return out.toByteArray();
  }

  /** Enrols an authenticator for the session's user and returns its secret. */
  private byte[] enrolTotp(MockHttpSession session) throws Exception {
    MvcResult started = begin(session, "{\"action\":\"totp\",\"revision\":\"" + revision(session) + "\"}");
    String flow = json(started).path("flowId").asText();
    JsonNode setup = json(advance(session, flow, password()));
    assertThat(setup.path("step").asText()).isEqualTo("code");
    assertThat(setup.path("qrImage").asText()).startsWith("data:image/png;base64,");
    byte[] secret = base32Decode(setup.path("setupKey").asText());
    secrets.put(session, secret);
    long step = Totp.stepAt(clock.instant().getEpochSecond());
    JsonNode done = json(advance(session, flow, code(Totp.code(secret, step))));
    assertThat(done.path("result").asText()).isEqualTo("updated");
    return secret;
  }

  @Test
  void publicConfigurationListsEveryMethodAndFlagsTheOnesThatCannotWork() throws Exception {
    mvc.perform(get("/api/security/public")).andExpect(status().isOk())
        .andExpect(jsonPath("$.methods.length()").value(2)).andExpect(jsonPath("$.methods[0]").value("password"))
        .andExpect(jsonPath("$.methods[1]").value("email-code"))
        // E-mail codes are always listed but flagged while this server cannot send mail.
        .andExpect(jsonPath("$.unavailable[0]").value("email-code"));
    mvc.perform(get("/api/security/profile")).andExpect(status().isUnauthorized());
  }

  @Test
  void profileShowsOnlyTheSignedInUsersOwnSettings() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(status().isOk())
        .andExpect(jsonPath("$.mfa").value("off")).andExpect(jsonPath("$.totpEnabled").value(false))
        .andExpect(jsonPath("$.passwordEnabled").value(true)).andExpect(jsonPath("$.passkeys.length()").value(0))
        .andExpect(jsonPath("$.policy.allowSyncedPasskeys").value(true));
  }

  @Test
  void authenticatorEnrolmentNeedsThePasswordAndAValidCode() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String flow = json(begin(alice, "{\"action\":\"totp\",\"revision\":\"" + revision(alice) + "\"}")).path("flowId").asText();

    MvcResult wrong = advance(alice, flow, "{\"kind\":\"password\",\"value\":\"not-the-password\"}");
    assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
    assertThat(json(wrong).path("attemptsLeft").asInt()).isEqualTo(4);

    JsonNode setup = json(advance(alice, flow, password()));
    byte[] secret = base32Decode(setup.path("setupKey").asText());
    MvcResult badCode = advance(alice, flow, code("000000".equals(Totp.code(secret, Totp.stepAt(clock.instant().getEpochSecond()))) ? "111111" : "000000"));
    assertThat(badCode.getResponse().getStatus()).isEqualTo(401);
    assertThat(jdbc.sql("SELECT totp_enabled FROM user_security WHERE user_id = (SELECT id FROM users WHERE username = 'alice@test.local')")
        .query(Boolean.class).single()).isFalse();

    long step = Totp.stepAt(clock.instant().getEpochSecond());
    assertThat(json(advance(alice, flow, code(Totp.code(secret, step)))).path("result").asText()).isEqualTo("updated");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.totpEnabled").value(true));
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'security.totp.enabled'").query(Long.class).single()).isEqualTo(1L);
    String stored = jdbc.sql("SELECT encode(totp_secret, 'hex') FROM user_security WHERE totp_secret IS NOT NULL").query(String.class).single();
    StringBuilder rawHex = new StringBuilder();
    for (byte b : secret) rawHex.append(String.format("%02x", b));
    StringBuilder keyHex = new StringBuilder();
    for (byte b : Totp.base32(secret).getBytes(java.nio.charset.StandardCharsets.US_ASCII)) keyHex.append(String.format("%02x", b));
    assertThat(stored).doesNotContain(rawHex).doesNotContain(keyHex);
  }

  @Test
  void aSecondFactorIsRequiredAtSignInAndACodeWorksOnlyOnce() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    byte[] secret = enrolTotp(alice);
    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"totp\"}");

    // The old one-step endpoint must not open a session any more.
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"alice@test.local\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isUnauthorized());

    JsonNode first = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}"));
    assertThat(first.path("step").asText()).isEqualTo("code");
    assertThat(first.path("purpose").asText()).isEqualTo("sign-in");
    String flow = first.path("flowId").asText();
    long enrolled = Totp.stepAt(clock.instant().getEpochSecond());

    // The enrolment code is a replay, and the NEXT period's code is not valid yet: neither opens a session.
    assertThat(advance(null, flow, code(Totp.code(secret, enrolled))).getResponse().getStatus()).isEqualTo(401);
    assertThat(advance(null, flow, code(Totp.code(secret, enrolled + 1))).getResponse().getStatus()).isEqualTo(401);

    clock.advance(Duration.ofSeconds(30));
    MvcResult ok = advance(null, flow, code(Totp.code(secret, enrolled + 1)));
    assertThat(json(ok).path("result").asText()).isEqualTo("signed-in");
    MockHttpSession session = (MockHttpSession) ok.getRequest().getSession(false);
    mvc.perform(get("/api/session").session(session)).andExpect(jsonPath("$.name").value("Alice"));
    assertThat(advance(null, flow, code(Totp.code(secret, enrolled + 1))).getResponse().getStatus()).isEqualTo(400); // flow is single use
  }

  @Test
  void aCodeThatExpiredWhileItWasWaitingToBeSubmittedIsRefused() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    byte[] secret = enrolTotp(alice);
    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"totp\"}");
    clock.advance(Duration.ofSeconds(30)); // a fresh period after enrolment
    String flow = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}")).path("flowId").asText();
    String pasted = Totp.code(secret, Totp.stepAt(clock.instant().getEpochSecond())); // typed into the field...
    clock.advance(Duration.ofSeconds(31)); // ...and left to expire before Enter is pressed
    assertThat(advance(null, flow, code(pasted)).getResponse().getStatus()).isEqualTo(401);
    MvcResult fresh = advance(null, flow, code(Totp.code(secret, Totp.stepAt(clock.instant().getEpochSecond()))));
    assertThat(json(fresh).path("result").asText()).isEqualTo("signed-in");
  }

  @Test
  void wrongSecondFactorProofsEndTheFlowAndCountTowardsTheLock() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    enrolTotp(alice);
    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"totp\"}");
    String flow = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}")).path("flowId").asText();
    MvcResult last = null;
    for (int i = 0; i < 10; i++) last = advance(null, flow, code("123456")); // wrong codes allow ten tries
    assertThat(last.getResponse().getStatus()).isEqualTo(401);
    assertThat(json(last).path("code").asText()).isEqualTo("locked");
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}")
        .getResponse().getStatus()).isEqualTo(401);
  }

  @Test
  void unavailableMethodsAreRefusedNotFaked() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String revision = revision(alice);
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}").getResponse().getStatus()).isEqualTo(503);
    assertThat(begin(alice, "{\"action\":\"phone\",\"revision\":\"" + revision + "\",\"value\":\"+12025550123\"}").getResponse().getStatus()).isEqualTo(503);
    assertThat(begin(alice, "{\"action\":\"recovery-email\",\"revision\":\"" + revision + "\",\"value\":\"a@b.co\"}").getResponse().getStatus()).isEqualTo(503);
    assertThat(begin(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":true,\"mfa\":\"off\"}").getResponse().getStatus()).isEqualTo(503);
    assertThat(begin(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"sms\"}").getResponse().getStatus()).isEqualTo(503);
  }

  @Test
  void changesNeedASessionAMatchingRevisionAndALeftoverMethod() throws Exception {
    assertThat(begin(null, "{\"action\":\"totp\",\"revision\":\"1\"}").getResponse().getStatus()).isEqualTo(401);
    MockHttpSession alice = login("alice@test.local");
    MvcResult stale = begin(alice, "{\"action\":\"totp\",\"revision\":\"999\"}");
    assertThat(stale.getResponse().getStatus()).isEqualTo(400);
    assertThat(json(stale).path("reason").asText()).isEqualTo("stale-security");
    MvcResult noMethod = begin(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":false,\"emailCodeEnabled\":false,\"mfa\":\"off\"}");
    assertThat(json(noMethod).path("reason").asText()).isEqualTo("password-off-needs-setup");
    MvcResult notReady = begin(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"totp\"}");
    assertThat(json(notReady).path("reason").asText()).isEqualTo("method-not-ready");
  }

  @Test
  void aFlowBelongsToItsOwner() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession bob = login("bob@test.local");
    String flow = json(begin(alice, "{\"action\":\"totp\",\"revision\":\"" + revision(alice) + "\"}")).path("flowId").asText();
    assertThat(advance(bob, flow, password()).getResponse().getStatus()).isEqualTo(403);
    assertThat(advance(null, flow, password()).getResponse().getStatus()).isEqualTo(401);
    mvc.perform(delete("/api/security/flows/" + flow).with(csrf()).session(bob)).andExpect(status().isForbidden());
    mvc.perform(delete("/api/security/flows/" + flow).with(csrf()).session(alice)).andExpect(status().isNoContent());
    assertThat(advance(alice, flow, password()).getResponse().getStatus()).isEqualTo(400);
  }

  @Test
  void removingTheAuthenticatorFallsBackToNoSecondFactor() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    enrolTotp(alice);
    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"totp\"}");
    change(alice, "{\"action\":\"remove-method\",\"revision\":\"" + revision(alice) + "\",\"method\":\"totp\"}");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.totpEnabled").value(false)).andExpect(jsonPath("$.mfa").value("off"));
    login("alice@test.local"); // one-step sign-in works again
  }

  @Test
  void onlyAdminsChangeWorkspaceRulesAndTheyLimitPasskeyKinds() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession admin = login("admin@test.local");
    String policyRevision = json(mvc.perform(get("/api/security/profile").session(admin)).andReturn()).path("policy").path("revision").asText();
    String command = "{\"action\":\"workspace-policy\",\"policy\":{\"revision\":\"" + policyRevision
        + "\",\"forceEmailMfa\":false,\"allowSyncedPasskeys\":false,\"allowHardwareKeys\":true}}";
    assertThat(begin(alice, command).getResponse().getStatus()).isEqualTo(403);
    change(admin, command);
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.policy.allowSyncedPasskeys").value(false));
    MvcResult synced = begin(alice, "{\"action\":\"register-passkey\",\"revision\":\"" + revision(alice) + "\",\"name\":\"Laptop\",\"storage\":\"synced\"}");
    assertThat(json(synced).path("reason").asText()).isEqualTo("passkey-kind-not-allowed");
    String forced = command.replace("\"forceEmailMfa\":false", "\"forceEmailMfa\":true").replace(policyRevision, String.valueOf(Long.parseLong(policyRevision) + 1));
    assertThat(begin(admin, forced).getResponse().getStatus()).isEqualTo(503);
  }

  @Test
  void passkeyRegistrationOffersServerChosenOptionsAndRefusesForgedResponses() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    String flow = json(begin(alice, "{\"action\":\"register-passkey\",\"revision\":\"" + revision(alice) + "\",\"name\":\"Work key\",\"storage\":\"hardware\"}")).path("flowId").asText();
    JsonNode options = json(advance(alice, flow, password()));
    assertThat(options.path("step").asText()).isEqualTo("register-passkey");
    JsonNode o = options.path("options");
    assertThat(o.path("rp").path("id").asText()).isEqualTo("localhost");
    assertThat(o.path("challenge").asText()).hasSizeGreaterThanOrEqualTo(43);
    assertThat(o.path("authenticatorSelection").path("userVerification").asText()).isEqualTo("preferred");
    assertThat(o.path("authenticatorSelection").path("residentKey").asText()).isEqualTo("required");
    assertThat(o.path("authenticatorSelection").path("requireResidentKey").asBoolean()).isTrue();
    assertThat(o.path("authenticatorSelection").path("authenticatorAttachment").asText()).isEqualTo("cross-platform");
    assertThat(o.path("attestation").asText()).isEqualTo("none");

    String forged = "{\"kind\":\"credential\",\"id\":\"AAAA\",\"rawId\":\"AAAA\",\"type\":\"public-key\",\"clientDataJSON\":\"AAAA\",\"attestationObject\":\"AAAA\"}";
    MvcResult refused = advance(alice, flow, forged);
    assertThat(refused.getResponse().getStatus()).isEqualTo(400);
    assertThat(json(refused).path("reason").asText()).isEqualTo("passkey-invalid");
    assertThat(jdbc.sql("SELECT count(*) FROM passkeys").query(Long.class).single()).isZero();
  }

  @Test
  void passkeySignInIsRefusedBecausePasskeysAreASecondFactor() throws Exception {
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"passkey\"}").getResponse().getStatus()).isEqualTo(400);
  }
}
