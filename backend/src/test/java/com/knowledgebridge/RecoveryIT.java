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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.CodeDelivery;
import com.knowledgebridge.auth.Totp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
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
 * The workspace rule that every sign-in needs a second factor, the rules for switching password sign-in off, backup codes
 * and the two recovery routes (backup code, recovery e-mail), recovery sessions, and the administrator's reset.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(MutableClock.Config.class)
@TestPropertySource(properties = {"KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=", "kb.security.require-second-factor=true",
    "kb.security.hold-until-enrolled=true"})
class RecoveryIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final Pattern CODE = Pattern.compile("\\b(\\d{6})\\b");
  private static final Pattern BACKUP = Pattern.compile("^[A-Z2-9]{5}-[A-Z2-9]{5}$");

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired MutableClock clock;
  @MockitoBean CodeDelivery delivery;

  long adminId;
  long aliceId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    when(delivery.smsAvailable()).thenReturn(true);
    clock.set(Instant.parse("2026-10-21T12:00:05Z"));
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  // ---- helpers ---------------------------------------------------------------------------------------------------------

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

  /** A password-confirmed change; returns the final step's JSON. */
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
    assertThat(json(advance(session, flow, code(Totp.code(secret, Totp.stepAt(clock.instant().getEpochSecond()))))).path("result").asText())
        .isEqualTo("updated");
    return secret;
  }

  private String currentCode(byte[] secret) {
    return Totp.code(secret, Totp.stepAt(clock.instant().getEpochSecond()));
  }

  private void setPhone(long id, String phone) {
    jdbc.sql("UPDATE user_security SET phone = :p WHERE user_id = :u").param("p", phone).param("u", id).update();
  }

  private void ready(long id) {
    jdbc.sql("INSERT INTO user_security(user_id, webauthn_handle) VALUES (:u, :h) ON CONFLICT (user_id) DO NOTHING")
        .param("u", id).param("h", new byte[32]).update();
  }

  private String lastSmsCode() {
    ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
    verify(delivery, atLeastOnce()).sendSms(anyString(), text.capture());
    Matcher m = CODE.matcher(text.getValue());
    assertThat(m.find()).isTrue();
    return m.group(1);
  }

  private String lastEmailCode(String to) {
    ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
    verify(delivery, atLeastOnce()).sendEmail(eq(to), anyString(), text.capture());
    Matcher m = CODE.matcher(text.getValue());
    assertThat(m.find()).isTrue();
    return m.group(1);
  }

  private static String loginPassword(String email) {
    return "{\"action\":\"login\",\"email\":\"" + email + "\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}";
  }

  private void fakePasskey(long userId) {
    jdbc.sql("INSERT INTO passkeys(user_id, credential_id, credential_data, backup_eligible, name, storage) VALUES (:u, :c, :d, TRUE, 'Test', 'synced')")
        .param("u", userId).param("c", java.util.UUID.randomUUID().toString().getBytes()).param("d", new byte[8]).update();
  }

  // ---- every sign-in needs a second factor -----------------------------------------------------------------------------

  @Test
  void aPersonWithoutASecondFactorMaySignInOnlyToSetOneUp() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    mvc.perform(get("/api/session").session(alice)).andExpect(status().isOk()).andExpect(jsonPath("$.restriction").value("setup"));
    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isForbidden()).andExpect(jsonPath("$.reason").value("second-factor-required"));
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(status().isOk());

    enrolTotp(alice);

    mvc.perform(get("/api/session").session(alice)).andExpect(jsonPath("$.restriction").doesNotExist());
    mvc.perform(get("/api/knowledge").session(alice)).andExpect(status().isOk());
  }

  @Test
  void passwordAndEmailCodeSignInAreBothFollowedByTheAuthenticatorCode() throws Exception {
    MockHttpSession setup = legacyLogin("alice@test.local");
    byte[] secret = enrolTotp(setup);
    jdbc.sql("UPDATE user_security SET email_code_enabled = TRUE WHERE user_id = :u").param("u", aliceId).update();
    clock.advance(Duration.ofSeconds(30));

    JsonNode viaPassword = json(begin(null, loginPassword("alice@test.local")));
    assertThat(viaPassword.path("step").asText()).isEqualTo("code");
    assertThat(viaPassword.path("method").asText()).isEqualTo("totp");
    assertThat(viaPassword.has("alternatives")).isFalse();
    assertThat(json(advance(null, viaPassword.path("flowId").asText(), code(currentCode(secret)))).path("result").asText()).isEqualTo("signed-in");

    clock.advance(Duration.ofSeconds(30));
    JsonNode emailFlow = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}"));
    String emailCode = lastEmailCode("alice@test.local");
    JsonNode second = json(advance(null, emailFlow.path("flowId").asText(), code(emailCode)));
    assertThat(second.path("step").asText()).isEqualTo("code");
    assertThat(second.path("method").asText()).isEqualTo("totp");
    MvcResult done = advance(null, emailFlow.path("flowId").asText(), code(currentCode(secret)));
    assertThat(json(done).path("result").asText()).isEqualTo("signed-in");
  }

  @Test
  void aVerifiedNumberIsAnAlternativeSecondFactorAndTheChoiceCanBeSwitchedDuringSignIn() throws Exception {
    MockHttpSession setup = legacyLogin("alice@test.local");
    enrolTotp(setup);
    setPhone(aliceId, "+12025550123");
    clock.advance(Duration.ofSeconds(30));

    JsonNode first = json(begin(null, loginPassword("alice@test.local")));
    assertThat(first.path("method").asText()).isEqualTo("totp");
    assertThat(first.path("alternatives").get(0).asText()).isEqualTo("sms");

    JsonNode sms = json(advance(null, first.path("flowId").asText(), "{\"kind\":\"switch\",\"to\":\"sms\"}"));
    assertThat(sms.path("method").asText()).isEqualTo("sms");
    assertThat(sms.path("alternatives").get(0).asText()).isEqualTo("totp");
    String smsCode = lastSmsCode();
    MvcResult done = advance(null, first.path("flowId").asText(), code(smsCode));
    assertThat(json(done).path("result").asText()).isEqualTo("signed-in");
    // Switching to a method the person does not have is refused.
    JsonNode other = json(begin(null, loginPassword("alice@test.local")));
    assertThat(advance(null, other.path("flowId").asText(), "{\"kind\":\"switch\",\"to\":\"passkey\"}").getResponse().getStatus()).isEqualTo(400);
  }

  @Test
  void anAccountWithOnlyAPhoneStillHasASecondFactorWhenSmsWorks() throws Exception {
    ready(aliceId);
    setPhone(aliceId, "+12025550123");
    JsonNode first = json(begin(null, loginPassword("alice@test.local")));
    assertThat(first.path("method").asText()).isEqualTo("sms");
    assertThat(first.has("alternatives")).isFalse();
    assertThat(json(advance(null, first.path("flowId").asText(), code(lastSmsCode()))).path("result").asText()).isEqualTo("signed-in");
  }

  // ---- password sign-in can be switched off only when everything else exists ------------------------------------------------

  @Test
  void passwordSignInCannotBeSwitchedOffUntilPasskeyRecoveryEmailNumberAndAuthenticatorExist() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    String off = "{\"action\":\"preferences\",\"revision\":\"%s\",\"passwordEnabled\":false,\"emailCodeEnabled\":false,\"mfa\":\"off\"}";
    assertThat(profile(alice).path("passwordOffMissing").size()).isEqualTo(4);
    assertThat(json(begin(alice, off.formatted(revision(alice)))).path("reason").asText()).isEqualTo("password-off-needs-setup");

    enrolTotp(alice);
    assertThat(json(begin(alice, off.formatted(revision(alice)))).path("reason").asText()).isEqualTo("password-off-needs-setup");
    jdbc.sql("UPDATE user_security SET recovery_email = 'r@test.local', phone = '+12025550123' WHERE user_id = :u").param("u", aliceId).update();
    assertThat(profile(alice).path("passwordOffMissing").toString()).isEqualTo("[\"passkey\"]");
    assertThat(json(begin(alice, off.formatted(revision(alice)))).path("reason").asText()).isEqualTo("password-off-needs-setup");

    fakePasskey(aliceId);
    assertThat(profile(alice).path("passwordOffMissing").size()).isZero();
    assertThat(change(alice, off.formatted(revision(alice))).path("result").asText()).isEqualTo("updated");

    // Now a password no longer signs in, and none of the four methods may be removed.
    assertThat(begin(null, loginPassword("alice@test.local")).getResponse().getStatus()).isEqualTo(401);
    for (String method : List.of("totp", "phone", "recovery-email")) {
      MvcResult refused = begin(alice, "{\"action\":\"remove-method\",\"revision\":\"" + revision(alice) + "\",\"method\":\"" + method + "\"}");
      assertThat(json(refused).path("reason").asText()).as(method).isEqualTo("needed-for-passkey-sign-in");
    }
    long keyId = jdbc.sql("SELECT id FROM passkeys WHERE user_id = :u").param("u", aliceId).query(Long.class).single();
    MvcResult lastKey = begin(alice, "{\"action\":\"remove-method\",\"revision\":\"" + revision(alice) + "\",\"method\":\"passkey\",\"credentialId\":\"" + keyId + "\"}");
    assertThat(json(lastKey).path("reason").asText()).isEqualTo("needed-for-passkey-sign-in");
  }

  @Test
  void theLastAuthenticatorCanBeRemovedAfterAFullConfirmationAndSetupIsThenRequired() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    String remove = "{\"action\":\"remove-method\",\"revision\":\"%s\",\"method\":\"totp\"}";
    // The password alone is not enough: the current authenticator code is asked for as well.
    JsonNode started = json(begin(alice, remove.formatted(revision(alice))));
    JsonNode afterPassword = json(advance(alice, started.path("flowId").asText(), password()));
    assertThat(afterPassword.path("step").asText()).isEqualTo("code");
    assertThat(afterPassword.path("method").asText()).isEqualTo("totp");
    assertThat(afterPassword.path("purpose").asText()).isEqualTo("confirm-change");
    MvcResult wrong = advance(alice, afterPassword.path("flowId").asText(), code("000000"));
    assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
    assertThat(json(wrong).path("proof").asText()).isEqualTo("code");

    assertThat(drive(alice, json(begin(alice, remove.formatted(revision(alice))))).path("result").asText()).isEqualTo("updated");
    // Nobody is locked out: the next request simply asks them to set a new second factor up.
    mvc.perform(get("/api/session").session(alice)).andExpect(jsonPath("$.restriction").value("setup"));
  }

  @Test
  void aChangeCanBeConfirmedWithAnEmailCodeAndAResentCodeReplacesTheOldOne() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    JsonNode started = json(begin(alice, "{\"action\":\"backup-codes\",\"revision\":\"" + revision(alice) + "\"}"));
    assertThat(started.path("step").asText()).isEqualTo("password");
    assertThat(started.path("alternatives").toString()).contains("email-code");
    JsonNode viaEmail = json(advance(alice, started.path("flowId").asText(), "{\"kind\":\"switch\",\"to\":\"email-code\"}"));
    assertThat(viaEmail.path("step").asText()).isEqualTo("code");
    assertThat(viaEmail.path("method").asText()).isEqualTo("email");
    assertThat(viaEmail.path("purpose").asText()).isEqualTo("confirm-change");
    String first = lastEmailCode("alice@test.local");

    // Sending again within a minute is refused; after a minute a new code replaces the old one.
    MvcResult tooSoon = advance(alice, started.path("flowId").asText(), "{\"kind\":\"resend\"}");
    assertThat(json(tooSoon).path("reason").asText()).isEqualTo("resend-too-soon");
    jdbc.sql("UPDATE security_code_sends SET sent_at = now() - interval '2 minutes'").update();
    JsonNode again = json(advance(alice, started.path("flowId").asText(), "{\"kind\":\"resend\"}"));
    assertThat(again.path("step").asText()).isEqualTo("code");
    String second = lastEmailCode("alice@test.local");
    if (!first.equals(second)) {
      assertThat(advance(alice, started.path("flowId").asText(), code(first)).getResponse().getStatus()).isEqualTo(401);
    }
    JsonNode done = json(advance(alice, started.path("flowId").asText(), code(second)));
    assertThat(done.path("result").asText()).isEqualTo("updated");
    assertThat(done.path("backupCodes").size()).isEqualTo(10);
  }

  // ---- backup codes ---------------------------------------------------------------------------------------------------------

  @Test
  void backupCodesAreShownOnceStoredHashedAndReplacedOrDeletedOnRequest() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    JsonNode first = change(alice, "{\"action\":\"backup-codes\",\"revision\":\"" + revision(alice) + "\"}");
    assertThat(first.path("result").asText()).isEqualTo("updated");
    List<String> codes = new ArrayList<>();
    first.path("backupCodes").forEach(c -> codes.add(c.asText()));
    assertThat(codes).hasSize(10).doesNotHaveDuplicates().allMatch(c -> BACKUP.matcher(c).matches());
    assertThat(profile(alice).path("backupCodes").asInt()).isEqualTo(10);
    assertThat(jdbc.sql("SELECT string_agg(code_hash, ',') FROM backup_codes").query(String.class).single())
        .doesNotContain(codes.get(0)).doesNotContain(codes.get(0).replace("-", "")).startsWith("{argon2id}");

    JsonNode second = change(alice, "{\"action\":\"backup-codes\",\"revision\":\"" + revision(alice) + "\"}");
    assertThat(jdbc.sql("SELECT count(*) FROM backup_codes").query(Long.class).single()).isEqualTo(10L);
    String stale = codes.get(0);
    JsonNode attempt = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    assertThat(advance(null, attempt.path("flowId").asText(), code(stale)).getResponse().getStatus()).isEqualTo(401); // replaced codes are dead
    assertThat(second.path("backupCodes").size()).isEqualTo(10);

    change(alice, "{\"action\":\"delete-backup-codes\",\"revision\":\"" + revision(alice) + "\"}");
    assertThat(profile(alice).path("backupCodes").asInt()).isZero();
    assertThat(jdbc.sql("SELECT count(*) FROM backup_codes").query(Long.class).single()).isZero();
  }

  // ---- recovery -------------------------------------------------------------------------------------------------------------------

  private List<String> backupCodesFor(MockHttpSession session) throws Exception {
    JsonNode done = change(session, "{\"action\":\"backup-codes\",\"revision\":\"" + revision(session) + "\"}");
    List<String> codes = new ArrayList<>();
    done.path("backupCodes").forEach(c -> codes.add(c.asText()));
    return codes;
  }

  @Test
  void aBackupCodeOpensARecoveryModeSessionThatCanReplaceOldMethodsAndEndsOtherSessions() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    setPhone(aliceId, "+12025550123");
    List<String> codes = backupCodesFor(alice);

    JsonNode begun = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    assertThat(begun.path("step").asText()).isEqualTo("code");
    assertThat(begun.path("method").asText()).isEqualTo("backup");
    assertThat(begun.path("purpose").asText()).isEqualTo("recover");
    assertThat(begun.has("destination")).isFalse();
    MvcResult granted = advance(null, begun.path("flowId").asText(), code(codes.get(3).toLowerCase().replace("-", " ")));
    assertThat(json(granted).path("result").asText()).isEqualTo("recovery");
    MockHttpSession recovery = (MockHttpSession) granted.getRequest().getSession(false);

    // The code is spent, and every other session of the account has ended.
    JsonNode again = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    assertThat(advance(null, again.path("flowId").asText(), code(codes.get(3))).getResponse().getStatus()).isEqualTo(401);
    mvc.perform(get("/api/session").session(alice)).andExpect(status().isUnauthorized());
    assertThat(profile(recovery).path("backupCodes").asInt()).isEqualTo(9);
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'security.recovery.used'").query(Long.class).single()).isEqualTo(1L);

    // Recovery mode: only the security screens work.
    mvc.perform(get("/api/session").session(recovery)).andExpect(jsonPath("$.restriction").value("recovery"));
    mvc.perform(get("/api/knowledge").session(recovery)).andExpect(status().isForbidden()).andExpect(jsonPath("$.reason").value("recovery-mode"));

    // The old authenticator and number can be removed without the lost password, then a new authenticator added.
    assertThat(json(begin(recovery, "{\"action\":\"remove-method\",\"revision\":\"" + revision(recovery) + "\",\"method\":\"totp\"}")).path("result").asText()).isEqualTo("updated");
    assertThat(json(begin(recovery, "{\"action\":\"remove-method\",\"revision\":\"" + revision(recovery) + "\",\"method\":\"phone\"}")).path("result").asText()).isEqualTo("updated");
    assertThat(profile(recovery).path("totpEnabled").asBoolean()).isFalse();
    JsonNode setup = json(begin(recovery, "{\"action\":\"totp\",\"revision\":\"" + revision(recovery) + "\"}"));
    assertThat(setup.path("step").asText()).isEqualTo("code");
    byte[] secret = base32Decode(setup.path("setupKey").asText());
    assertThat(json(advance(recovery, setup.path("flowId").asText(), code(currentCode(secret)))).path("result").asText()).isEqualTo("updated");

    // A new password closes recovery mode; the person then signs in normally with the new password and the new authenticator.
    assertThat(json(begin(recovery, "{\"action\":\"new-password\",\"value\":\"A-Brand-New-Passphrase-9!\"}")).path("result").asText()).isEqualTo("updated");
    mvc.perform(get("/api/session").session(recovery)).andExpect(status().isUnauthorized());
    clock.advance(Duration.ofSeconds(30));
    JsonNode normal = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"A-Brand-New-Passphrase-9!\"}"));
    assertThat(normal.path("method").asText()).isEqualTo("totp");
    assertThat(json(advance(null, normal.path("flowId").asText(), code(currentCode(secret)))).path("result").asText()).isEqualTo("signed-in");
  }

  @Test
  void aNewPasswordNeedsRecoveryModeAndFollowsThePasswordPolicy() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    assertThat(json(begin(alice, "{\"action\":\"new-password\",\"value\":\"A-Brand-New-Passphrase-9!\"}")).path("reason").asText()).isEqualTo("recovery-only");
    List<String> codes = backupCodesFor(alice);
    JsonNode begun = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    MockHttpSession recovery = (MockHttpSession) advance(null, begun.path("flowId").asText(), code(codes.get(0))).getRequest().getSession(false);
    assertThat(json(begin(recovery, "{\"action\":\"new-password\",\"value\":\"short\"}")).path("reason").asText()).isEqualTo("too-short");
  }

  @Test
  void aRecoverySessionEndsAfterItsTimeAndWrongCodesCountTowardsTheLock() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    List<String> codes = backupCodesFor(alice);
    JsonNode begun = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    MockHttpSession recovery = (MockHttpSession) advance(null, begun.path("flowId").asText(), code(codes.get(1))).getRequest().getSession(false);
    recovery.setAttribute("kb.recovery.until", 1L);
    mvc.perform(get("/api/security/profile").session(recovery)).andExpect(status().isUnauthorized());

    JsonNode wrong = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    MvcResult last = null;
    for (int i = 0; i < 10; i++) last = advance(null, wrong.path("flowId").asText(), code("AAAAA-AAAAA"));
    assertThat(json(last).path("code").asText()).isEqualTo("locked");
  }

  @Test
  void theRecoveryEmailRouteWorksAndLooksTheSameForUnknownAddresses() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    jdbc.sql("UPDATE user_security SET recovery_email = 'rescue@test.local' WHERE user_id = :u").param("u", aliceId).update();

    JsonNode real = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"recovery-email\"}"));
    JsonNode fake = json(begin(null, "{\"action\":\"login\",\"email\":\"nobody@test.local\",\"method\":\"recovery-email\"}"));
    assertThat(real.propertyNames().iterator().next()).isEqualTo(fake.propertyNames().iterator().next());
    assertThat(real.path("step").asText()).isEqualTo(fake.path("step").asText());
    assertThat(real.path("purpose").asText()).isEqualTo("recover").isEqualTo(fake.path("purpose").asText());
    assertThat(real.has("destination") || fake.has("destination")).isFalse();
    verify(delivery, never()).sendEmail(eq("nobody@test.local"), anyString(), anyString());

    String sent = lastEmailCode("rescue@test.local");
    MvcResult granted = advance(null, real.path("flowId").asText(), code(sent));
    assertThat(json(granted).path("result").asText()).isEqualTo("recovery");
    assertThat(advance(null, fake.path("flowId").asText(), code("123456")).getResponse().getStatus()).isEqualTo(401);
    // The account owner is told that recovery was used.
    verify(delivery, atLeastOnce()).sendEmail(eq("alice@test.local"), eq("Recovery used on your KnowledgeBridge account"), anyString());
  }

  @Test
  void recoveryByBackupCodeLooksTheSameForAnAccountWithoutCodes() throws Exception {
    JsonNode none = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"backup-code\"}"));
    JsonNode unknown = json(begin(null, "{\"action\":\"login\",\"email\":\"nobody@test.local\",\"method\":\"backup-code\"}"));
    assertThat(none.path("step").asText()).isEqualTo(unknown.path("step").asText());
    assertThat(none.path("method").asText()).isEqualTo(unknown.path("method").asText());
    MvcResult refusedKnown = advance(null, none.path("flowId").asText(), code("ABCDE-FGHJK"));
    MvcResult refusedUnknown = advance(null, unknown.path("flowId").asText(), code("ABCDE-FGHJK"));
    assertThat(refusedKnown.getResponse().getStatus()).isEqualTo(401).isEqualTo(refusedUnknown.getResponse().getStatus());
    assertThat(json(refusedKnown).path("attemptsLeft").asInt()).isEqualTo(9); // code mistakes allow ten tries
  }

  // ---- administrator reset -------------------------------------------------------------------------------------------------------

  @Test
  void anAdministratorCanResetAPersonsSignInMethodsButNotTheirOwnAndNobodyElseCan() throws Exception {
    MockHttpSession alice = legacyLogin("alice@test.local");
    enrolTotp(alice);
    setPhone(aliceId, "+12025550123");
    fakePasskey(aliceId);
    backupCodesFor(alice);
    jdbc.sql("UPDATE user_security SET password_enabled = FALSE WHERE user_id = :u").param("u", aliceId).update();
    MockHttpSession admin = legacyLogin("admin@test.local");
    enrolTotp(admin); // administrators need a second factor like everyone else before they can use the admin screens

    mvc.perform(post("/api/admin/users/" + aliceId + "/reset-security").session(alice).with(csrf())).andExpect(status().isForbidden());
    mvc.perform(post("/api/admin/users/" + adminId + "/reset-security").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(post("/api/admin/users/" + aliceId + "/reset-security").session(admin).with(csrf())).andExpect(status().isOk());

    assertThat(jdbc.sql("SELECT count(*) FROM passkeys WHERE user_id = :u").param("u", aliceId).query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT count(*) FROM backup_codes WHERE user_id = :u").param("u", aliceId).query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT totp_enabled OR phone IS NOT NULL OR recovery_email IS NOT NULL FROM user_security WHERE user_id = :u")
        .param("u", aliceId).query(Boolean.class).single()).isFalse();
    assertThat(jdbc.sql("SELECT password_enabled FROM user_security WHERE user_id = :u").param("u", aliceId).query(Boolean.class).single()).isTrue();
    mvc.perform(get("/api/session").session(alice)).andExpect(status().isUnauthorized());
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'user.security-reset'").query(Long.class).single()).isEqualTo(1L);
    // After the reset Alice signs in with her password and is taken to set up again.
    MockHttpSession again = legacyLogin("alice@test.local");
    mvc.perform(get("/api/session").session(again)).andExpect(jsonPath("$.restriction").value("setup"));
  }
}
