package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.CodeDelivery;
import com.knowledgebridge.auth.Totp;
import java.time.Duration;
import java.time.Instant;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * Error wording and lock limits for codes, the per-method second-factor switches, setup progress and reminders, and the
 * password reset by e-mail code.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@TestPropertySource(properties = {"KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=", "kb.security.require-second-factor=true",
    "kb.security.hold-until-enrolled=true"})
class SigninOptionsIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final Pattern CODE = Pattern.compile("\\b(\\d{6})\\b");
  private static final String STRONG = "A-Brand-New-Passphrase-9!";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired MutableClock clock;
  @MockitoBean CodeDelivery delivery;

  long aliceId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    when(delivery.smsAvailable()).thenReturn(true);
    clock.set(Instant.parse("2026-10-21T12:00:05Z"));
    user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  private MockHttpSession legacyLogin(String email) throws Exception {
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

  private MvcResult advance(MockHttpSession session, String flow, String proof) throws Exception {
    var request = post("/api/security/flows/" + flow + "/advance").with(csrf()).contentType(JSON).content(proof);
    if (session != null) request.session(session);
    return mvc.perform(request).andReturn();
  }

  private static String code(String value) {
    return "{\"kind\":\"code\",\"value\":\"" + value + "\"}";
  }

  private static String password() {
    return "{\"kind\":\"password\",\"value\":\"" + PASSWORD + "\"}";
  }

  private String revision(MockHttpSession session) throws Exception {
    return json(mvc.perform(get("/api/security/profile").session(session)).andReturn()).path("revision").asText();
  }

  private JsonNode profile(MockHttpSession session) throws Exception {
    return json(mvc.perform(get("/api/security/profile").session(session)).andExpect(status().isOk()).andReturn());
  }

  private JsonNode change(MockHttpSession session, String command) throws Exception {
    MvcResult started = begin(session, command);
    assertThat(started.getResponse().getStatus()).as(started.getResponse().getContentAsString()).isEqualTo(200);
    return drive(session, json(started));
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

  private byte[] enrolTotp(MockHttpSession session) throws Exception {
    String flow = json(begin(session, "{\"action\":\"totp\",\"revision\":\"" + revision(session) + "\"}")).path("flowId").asText();
    JsonNode setup = json(advance(session, flow, password()));
    byte[] secret = base32Decode(setup.path("setupKey").asText());
    secrets.put(session, secret);
    advance(session, flow, code(Totp.code(secret, Totp.stepAt(clock.instant().getEpochSecond()))));
    return secret;
  }

  private String mailedCode(String to) {
    ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
    verify(delivery, atLeastOnce()).sendEmail(eq(to), anyString(), text.capture());
    Matcher m = CODE.matcher(text.getValue());
    assertThat(m.find()).as(text.getValue()).isTrue();
    return m.group(1);
  }

  private static String loginPassword(String pw) {
    return "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + pw + "\"}";
  }

  // ---- wording and limits ---------------------------------------------------------------------------------------------------

  @Test
  void wrongPasswordsAreCountedToFiveAndWrongCodesToTenAndEachAnswerNamesWhatWasWrong() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    clock.advance(Duration.ofSeconds(30));

    MvcResult badPassword = begin(null, loginPassword("wrong-password-1"));
    assertThat(badPassword.getResponse().getStatus()).isEqualTo(401);
    assertThat(json(badPassword).path("proof").asText()).isEqualTo("password");
    assertThat(json(badPassword).path("attemptsLeft").asInt()).isEqualTo(4);

    String flow = json(begin(null, loginPassword(PASSWORD))).path("flowId").asText();
    for (int tried = 1; tried <= 9; tried++) {
      MvcResult wrong = advance(null, flow, code("000000"));
      assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
      assertThat(json(wrong).path("proof").asText()).isEqualTo("code");
      assertThat(json(wrong).path("attemptsLeft").asInt()).as("after " + tried).isEqualTo(10 - tried);
    }
    MvcResult tenth = advance(null, flow, code("000000"));
    assertThat(json(tenth).path("code").asText()).isEqualTo("locked");
    assertThat(begin(null, loginPassword(PASSWORD)).getResponse().getStatus()).isEqualTo(401);
    assertThat(json(begin(null, loginPassword(PASSWORD))).path("code").asText()).isEqualTo("locked");
  }

  // ---- second factor switches per sign-in method ---------------------------------------------------------------------------

  @Test
  void aPersonCanSwitchTheSecondFactorOffForOneMethodAndItStaysOnForTheOthers() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    byte[] secret = enrolTotp(alice);
    JsonNode before = profile(alice);
    assertThat(before.path("secondFactorPassword").asBoolean()).isTrue();
    assertThat(before.path("secondFactorPasskey").asBoolean()).isTrue();
    assertThat(before.path("secondFactorEmail").asBoolean()).isTrue();

    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":true,\"mfa\":\"totp\","
        + "\"secondFactorPassword\":false,\"secondFactorEmail\":true}");
    JsonNode after = profile(alice);
    assertThat(after.path("secondFactorPassword").asBoolean()).isFalse();
    assertThat(after.path("secondFactorEmail").asBoolean()).isTrue();
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'security.second-factor-switches'").query(Long.class).single()).isEqualTo(1L);

    // Password sign-in now signs in directly; the e-mail code route still ends in the authenticator step.
    assertThat(json(begin(null, loginPassword(PASSWORD))).path("result").asText()).isEqualTo("signed-in");
    clock.advance(Duration.ofSeconds(30));
    JsonNode emailFlow = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}"));
    JsonNode second = json(advance(null, emailFlow.path("flowId").asText(), code(mailedCode("alice@test.local"))));
    assertThat(second.path("step").asText()).isEqualTo("code");
    assertThat(second.path("method").asText()).isEqualTo("totp");
    assertThat(secret).isNotEmpty();
  }

  @Test
  void aPersonWhoSwitchedEverythingOffIsNotForcedToSetUpASecondFactor() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    assertThat(json(mvc.perform(get("/api/session").session(alice)).andReturn()).path("restriction").asText()).isEqualTo("setup");
    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"off\","
        + "\"secondFactorPassword\":false,\"secondFactorPasskey\":false,\"secondFactorEmail\":false}");
    assertThat(json(mvc.perform(get("/api/session").session(alice)).andReturn()).has("restriction")).isFalse();
    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isOk());
  }

  // ---- setup progress and reminders ----------------------------------------------------------------------------------------------

  @Test
  void setupProgressListsWhatIsOpenAndRemindersCanOnlyBeSwitchedOffWhenEverythingIsDone() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    JsonNode fresh = profile(alice);
    assertThat(fresh.path("setupComplete").asBoolean()).isFalse();
    assertThat(fresh.path("remindersEnabled").asBoolean()).isTrue();
    assertThat(fresh.path("setupMissing").toString()).isEqualTo("[\"totp\",\"passkey\",\"recovery-email\",\"phone\",\"backup-codes\"]");

    String off = "{\"action\":\"preferences\",\"revision\":\"%s\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"off\",\"remindersEnabled\":false}";
    assertThat(json(begin(alice, off.formatted(revision(alice)))).path("reason").asText()).isEqualTo("setup-incomplete");

    enrolTotp(alice);
    jdbc.sql("UPDATE user_security SET recovery_email = 'r@test.local', phone = '+12025550123' WHERE user_id = :u").param("u", aliceId).update();
    jdbc.sql("INSERT INTO passkeys(user_id, credential_id, credential_data, backup_eligible, name, storage) VALUES (:u, :c, :d, TRUE, 'Test', 'synced')")
        .param("u", aliceId).param("c", new byte[] {1, 2, 3}).param("d", new byte[8]).update();
    change(alice, "{\"action\":\"backup-codes\",\"revision\":\"" + revision(alice) + "\"}");

    JsonNode done = profile(alice);
    assertThat(done.path("setupComplete").asBoolean()).isTrue();
    assertThat(done.path("setupMissing").size()).isZero();
    change(alice, off.formatted(revision(alice)));
    assertThat(profile(alice).path("remindersEnabled").asBoolean()).isFalse();
  }

  @Test
  void setupItemsThisServerCannotOfferAreNotCounted() throws Exception {
    when(delivery.emailAvailable()).thenReturn(false);
    when(delivery.smsAvailable()).thenReturn(false);
    MockHttpSession alice = legacyLogin("alice@test.local");
    assertThat(profile(alice).path("setupMissing").toString()).isEqualTo("[\"totp\",\"passkey\",\"backup-codes\"]");
  }

  // ---- password reset by e-mail code ----------------------------------------------------------------------------------------------

  @Test
  void forgottenPasswordsAreResetWithACodeSentToTheAccountAddressNotTheRecoveryAddress() throws Exception {
    jdbc.sql("INSERT INTO user_security(user_id, webauthn_handle, recovery_email) VALUES (:u, :h, 'rescue@test.local')").param("u", aliceId).param("h", new byte[32]).update();

    JsonNode begun = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password-reset\"}"));
    assertThat(begun.path("step").asText()).isEqualTo("code");
    assertThat(begun.path("purpose").asText()).isEqualTo("reset");
    verify(delivery, never()).sendEmail(eq("rescue@test.local"), anyString(), anyString());
    String mailed = mailedCode("alice@test.local");

    String flow = begun.path("flowId").asText();
    assertThat(advance(null, flow, code("000000")).getResponse().getStatus()).isEqualTo(401);
    JsonNode next = json(advance(null, flow, code(mailed)));
    assertThat(next.path("step").asText()).isEqualTo("new-password");

    // A password that breaks the rules is refused and the flow stays open; a good one finishes it.
    MvcResult weak = advance(null, flow, "{\"kind\":\"new-password\",\"value\":\"alllowercase1!\"}");
    assertThat(weak.getResponse().getStatus()).isEqualTo(400);
    assertThat(json(weak).path("reason").asText()).isEqualTo("needs-uppercase");
    assertThat(json(advance(null, flow, "{\"kind\":\"new-password\",\"value\":\"" + STRONG + "\"}")).path("result").asText()).isEqualTo("updated");

    assertThat(begin(null, loginPassword(PASSWORD)).getResponse().getStatus()).isEqualTo(401);
    assertThat(json(begin(null, loginPassword(STRONG))).path("result").asText()).isEqualTo("signed-in");
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'security.password.reset-by-email'").query(Long.class).single()).isEqualTo(1L);
    assertThat(advance(null, flow, "{\"kind\":\"new-password\",\"value\":\"" + STRONG + "x\"}").getResponse().getStatus()).isEqualTo(400); // single use
  }

  @Test
  void theResetLooksTheSameForUnknownAddressesAndNeverMailsThem() throws Exception {
    JsonNode real = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password-reset\"}"));
    JsonNode fake = json(begin(null, "{\"action\":\"login\",\"email\":\"nobody@test.local\",\"method\":\"password-reset\"}"));
    assertThat(real.path("step").asText()).isEqualTo(fake.path("step").asText());
    assertThat(real.path("purpose").asText()).isEqualTo(fake.path("purpose").asText());
    verify(delivery, never()).sendEmail(eq("nobody@test.local"), anyString(), anyString());
    assertThat(advance(null, fake.path("flowId").asText(), code("123456")).getResponse().getStatus()).isEqualTo(401);
  }

  @Test
  void aSignedInPersonCanAskForTheSameCodeFromSettingsAndAnLockedAccountCannotReset() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    JsonNode begun = json(begin(alice, "{\"action\":\"password-by-email\"}"));
    assertThat(begun.path("purpose").asText()).isEqualTo("reset");
    String flow = begun.path("flowId").asText();
    assertThat(json(advance(null, flow, code(mailedCode("alice@test.local")))).path("step").asText()).isEqualTo("new-password");
    assertThat(json(advance(null, flow, "{\"kind\":\"new-password\",\"value\":\"" + STRONG + "\"}")).path("result").asText()).isEqualTo("updated");
    mvc.perform(get("/api/session").session(alice)).andExpect(status().isUnauthorized()); // every session ended

    for (int i = 0; i < 5; i++) begin(null, loginPassword("wrong-password-" + i));
    assertThat(json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password-reset\"}")).path("code").asText()).isEqualTo("locked");
  }
}
