package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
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
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** E-mail sign-in codes, SMS second factor, verified phone and recovery e-mail, and the workspace "e-mail + second factor" rule. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = "KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=")
class CodeLoginIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  private static final Pattern CODE = Pattern.compile("\\b(\\d{6})\\b");

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @MockitoBean CodeDelivery delivery;

  long adminId;
  long aliceId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    when(delivery.smsAvailable()).thenReturn(true);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).query(Long.class).single();
  }

  /** Gives a user security settings directly (as if set up earlier). */
  private void settings(long id, boolean emailCodes, String mfa, String phone) {
    jdbc.sql("""
        INSERT INTO user_security(user_id, webauthn_handle, email_code_enabled, mfa, phone) VALUES (:u, :h, :e, :m, :p)
        ON CONFLICT (user_id) DO UPDATE SET email_code_enabled = :e, mfa = :m, phone = :p""")
        .param("u", id).param("h", new byte[32]).param("e", emailCodes).param("m", mfa).param("p", phone).update();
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

  private String sentEmailCode() {
    ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
    verify(delivery, org.mockito.Mockito.atLeastOnce()).sendEmail(anyString(), anyString(), text.capture());
    return extract(text.getValue());
  }

  private String sentSmsCode() {
    ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
    verify(delivery, org.mockito.Mockito.atLeastOnce()).sendSms(anyString(), text.capture());
    return extract(text.getValue());
  }

  private static String extract(String message) {
    Matcher m = CODE.matcher(message);
    assertThat(m.find()).as(message).isTrue();
    return m.group(1);
  }

  private String revision(MockHttpSession session) throws Exception {
    return json(mvc.perform(get("/api/security/profile").session(session)).andReturn()).path("revision").asText();
  }

  private void change(MockHttpSession session, String command) throws Exception {
    MvcResult started = begin(session, command);
    assertThat(started.getResponse().getStatus()).as(started.getResponse().getContentAsString()).isEqualTo(200);
    JsonNode step = json(started);
    for (int i = 0; i < 4 && !"complete".equals(step.path("step").asText()); i++) {
      String flow = step.path("flowId").asText();
      String kind = step.path("step").asText();
      String proof = "password".equals(kind) ? password()
          : "sms".equals(step.path("method").asText()) ? code(sentSmsCode()) : code(sentEmailCode());
      step = json(advance(session, flow, proof));
    }
    assertThat(step.path("result").asText()).isEqualTo("updated");
  }

  private String emailLogin(String email) throws Exception {
    return json(begin(null, "{\"action\":\"login\",\"email\":\"" + email + "\",\"method\":\"email-code\"}")).path("flowId").asText();
  }

  // ---- e-mail sign-in --------------------------------------------------------------------------------------------

  @Test
  void publicConfigurationOffersEmailCodesOnlyWhenEmailCanBeSent() throws Exception {
    mvc.perform(get("/api/security/public")).andExpect(jsonPath("$.methods.length()").value(2)).andExpect(jsonPath("$.methods[1]").value("email-code"));
    when(delivery.emailAvailable()).thenReturn(false);
    // The option stays visible so people can see it exists; it is flagged as unavailable on this server.
    mvc.perform(get("/api/security/public")).andExpect(jsonPath("$.methods.length()").value(2)).andExpect(jsonPath("$.unavailable[0]").value("email-code"));
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}").getResponse().getStatus()).isEqualTo(503);
  }

  @Test
  void anEnabledAccountSignsInWithACodeSentToItsAddressAndTheCodeIsNotStored() throws Exception {
    settings(aliceId, true, "off", null);
    JsonNode step = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}"));
    assertThat(step.path("step").asText()).isEqualTo("code");
    assertThat(step.path("method").asText()).isEqualTo("email");
    assertThat(step.path("purpose").asText()).isEqualTo("sign-in");
    assertThat(step.path("destination").asText()).isEqualTo("a•••@test.local");
    verify(delivery).sendEmail(eq("alice@test.local"), anyString(), anyString());
    String code = sentEmailCode();
    String flow = step.path("flowId").asText();
    assertThat(jdbc.sql("SELECT length(secret) FROM security_flows WHERE id = :i").param("i", flow).query(Integer.class).single()).isEqualTo(32);

    String wrong = code.equals("000000") ? "111111" : "000000";
    assertThat(advance(null, flow, code(wrong)).getResponse().getStatus()).isEqualTo(401);
    MvcResult ok = advance(null, flow, code(code));
    assertThat(json(ok).path("result").asText()).isEqualTo("signed-in");
    mvc.perform(get("/api/session").session((MockHttpSession) ok.getRequest().getSession(false))).andExpect(jsonPath("$.name").value("Alice"));
    assertThat(advance(null, flow, code(code)).getResponse().getStatus()).isEqualTo(400); // single use
  }

  @Test
  void unknownAndNotEnabledAddressesLookTheSameAndNothingIsSent() throws Exception {
    settings(aliceId, false, "off", null); // bob does not exist, alice has not turned e-mail codes on
    JsonNode real = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}"));
    JsonNode fake = json(begin(null, "{\"action\":\"login\",\"email\":\"nobody@test.local\",\"method\":\"email-code\"}"));
    assertThat(real.path("step").asText()).isEqualTo(fake.path("step").asText());
    assertThat(real.path("method").asText()).isEqualTo(fake.path("method").asText());
    assertThat(fake.path("destination").asText()).isEqualTo("n•••@test.local");
    verify(delivery, never()).sendEmail(anyString(), anyString(), anyString());
    for (JsonNode step : List.of(real, fake)) {
      MvcResult refused = advance(null, step.path("flowId").asText(), code("123456"));
      assertThat(refused.getResponse().getStatus()).isEqualTo(401);
      assertThat(refused.getResponse().getContentAsString()).contains("attemptsLeft");
    }
  }

  @Test
  void sendingIsLimitedPerAddress() throws Exception {
    settings(aliceId, true, "off", null);
    for (int i = 0; i < 5; i++) emailLogin("alice@test.local");
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}").getResponse().getStatus()).isEqualTo(503);
    verify(delivery, times(5)).sendEmail(anyString(), anyString(), anyString());
  }

  @Test
  void aFailedDeliveryIsReportedAsUnavailableAndLeavesNoFlow() throws Exception {
    settings(aliceId, true, "off", null);
    org.mockito.Mockito.doThrow(new CodeDelivery.DeliveryFailed()).when(delivery).sendEmail(anyString(), anyString(), anyString());
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}").getResponse().getStatus()).isEqualTo(503);
    assertThat(jdbc.sql("SELECT count(*) FROM security_flows").query(Long.class).single()).isZero();
  }

  // ---- phone, SMS second factor, recovery e-mail ----------------------------------------------------------------

  @Test
  void aPhoneIsVerifiedWithACodeThenUsedAsASecondFactorAtSignIn() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    JsonNode step = json(advance(alice, json(begin(alice, "{\"action\":\"phone\",\"revision\":\"" + revision(alice) + "\",\"value\":\"+12025550123\"}")).path("flowId").asText(), password()));
    assertThat(step.path("method").asText()).isEqualTo("sms");
    assertThat(step.path("purpose").asText()).isEqualTo("verify-contact");
    assertThat(step.path("destination").asText()).endsWith("23").doesNotContain("2025550");
    verify(delivery).sendSms(eq("+12025550123"), anyString());
    String flow = step.path("flowId").asText();
    assertThat(advance(alice, flow, code("000000".equals(sentSmsCode()) ? "111111" : "000000")).getResponse().getStatus()).isEqualTo(401);
    assertThat(json(advance(alice, flow, code(sentSmsCode()))).path("result").asText()).isEqualTo("updated");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.phone").value("+12025550123"));

    change(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"sms\"}");
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON).content("{\"email\":\"alice@test.local\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isUnauthorized());

    reset(delivery);
    when(delivery.smsAvailable()).thenReturn(true);
    JsonNode second = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}"));
    assertThat(second.path("method").asText()).isEqualTo("sms");
    assertThat(second.path("purpose").asText()).isEqualTo("sign-in");
    MvcResult ok = advance(null, second.path("flowId").asText(), code(sentSmsCode()));
    assertThat(json(ok).path("result").asText()).isEqualTo("signed-in");
  }

  @Test
  void aPhoneNeedsSmsToBeConfiguredAndAValidNumber() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    assertThat(begin(alice, "{\"action\":\"phone\",\"revision\":\"" + revision(alice) + "\",\"value\":\"12345\"}").getResponse().getStatus()).isEqualTo(400);
    when(delivery.smsAvailable()).thenReturn(false);
    assertThat(begin(alice, "{\"action\":\"phone\",\"revision\":\"" + revision(alice) + "\",\"value\":\"+12025550123\"}").getResponse().getStatus()).isEqualTo(503);
    when(delivery.smsAvailable()).thenReturn(true);
    MvcResult noPhone = begin(alice, "{\"action\":\"preferences\",\"revision\":\"" + revision(alice) + "\",\"passwordEnabled\":true,\"emailCodeEnabled\":false,\"mfa\":\"sms\"}");
    assertThat(json(noPhone).path("reason").asText()).isEqualTo("method-not-ready");
  }

  @Test
  void removingThePhoneEndsSmsAsTheSecondFactor() throws Exception {
    settings(aliceId, false, "sms", "+12025550123");
    // Alice cannot use the one-step endpoint any more, so she signs in with the SMS code.
    JsonNode step = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}"));
    MvcResult ok = advance(null, step.path("flowId").asText(), code(sentSmsCode()));
    MockHttpSession alice = (MockHttpSession) ok.getRequest().getSession(false);
    change(alice, "{\"action\":\"remove-method\",\"revision\":\"" + revision(alice) + "\",\"method\":\"phone\"}");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.phone").value(org.hamcrest.Matchers.nullValue())).andExpect(jsonPath("$.mfa").value("off"));
  }

  @Test
  void aRecoveryEmailIsVerifiedWithACodeSentToIt() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    JsonNode step = json(advance(alice, json(begin(alice, "{\"action\":\"recovery-email\",\"revision\":\"" + revision(alice) + "\",\"value\":\"alice.home@example.org\"}")).path("flowId").asText(), password()));
    assertThat(step.path("method").asText()).isEqualTo("email");
    assertThat(step.path("destination").asText()).isEqualTo("a•••@example.org");
    verify(delivery).sendEmail(eq("alice.home@example.org"), anyString(), anyString());
    assertThat(json(advance(alice, step.path("flowId").asText(), code(sentEmailCode()))).path("result").asText()).isEqualTo("updated");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.recoveryEmail").value("alice.home@example.org"));
    change(alice, "{\"action\":\"remove-method\",\"revision\":\"" + revision(alice) + "\",\"method\":\"recovery-email\"}");
    mvc.perform(get("/api/security/profile").session(alice)).andExpect(jsonPath("$.recoveryEmail").value(org.hamcrest.Matchers.nullValue()));
  }

  @Test
  void anEmailCodeIsFollowedByTheSecondFactorTheAccountAsksFor() throws Exception {
    settings(aliceId, true, "sms", "+12025550123");
    JsonNode first = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}"));
    JsonNode second = json(advance(null, first.path("flowId").asText(), code(sentEmailCode())));
    assertThat(second.path("step").asText()).isEqualTo("code");
    assertThat(second.path("method").asText()).isEqualTo("sms");
    assertThat(second.path("flowId").asText()).isEqualTo(first.path("flowId").asText());
    MvcResult ok = advance(null, second.path("flowId").asText(), code(sentSmsCode()));
    assertThat(json(ok).path("result").asText()).isEqualTo("signed-in");
  }

  // ---- the workspace rule -------------------------------------------------------------------------------------------

  private void forceRule(MockHttpSession admin, boolean on) throws Exception {
    String policyRevision = json(mvc.perform(get("/api/security/profile").session(admin)).andReturn()).path("policy").path("revision").asText();
    change(admin, "{\"action\":\"workspace-policy\",\"policy\":{\"revision\":\"" + policyRevision + "\",\"forceEmailMfa\":" + on
        + ",\"allowSyncedPasskeys\":true,\"allowHardwareKeys\":true}}");
  }

  @Test
  void theRuleNeedsEverybodyToHaveASecondFactorThenDisablesPasswordsAndRequiresCodes() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String policyRevision = json(mvc.perform(get("/api/security/profile").session(admin)).andReturn()).path("policy").path("revision").asText();
    MvcResult refused = begin(admin, "{\"action\":\"workspace-policy\",\"policy\":{\"revision\":\"" + policyRevision
        + "\",\"forceEmailMfa\":true,\"allowSyncedPasskeys\":true,\"allowHardwareKeys\":true}}");
    assertThat(json(refused).path("reason").asText()).isEqualTo("users-without-second-factor");

    // Give both people a verified phone and SMS as second factor, then switch the rule on.
    settings(adminId, false, "sms", "+12025550100");
    settings(aliceId, false, "sms", "+12025550123");
    forceRule(admin, true);

    mvc.perform(get("/api/security/public")).andExpect(jsonPath("$.methods.length()").value(1)).andExpect(jsonPath("$.methods[0]").value("email-code"));
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON).content("{\"email\":\"alice@test.local\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isUnauthorized());
    assertThat(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"password\",\"password\":\"" + PASSWORD + "\"}").getResponse().getStatus()).isEqualTo(401);

    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    when(delivery.smsAvailable()).thenReturn(true);
    JsonNode first = json(begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}"));
    JsonNode second = json(advance(null, first.path("flowId").asText(), code(sentEmailCode())));
    assertThat(second.path("method").asText()).isEqualTo("sms");
    assertThat(json(advance(null, second.path("flowId").asText(), code(sentSmsCode()))).path("result").asText()).isEqualTo("signed-in");

    // Someone without a second factor is refused after the e-mail step, never signed in with e-mail alone.
    user("bob@test.local", "Bob", "USER");
    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    JsonNode bob = json(begin(null, "{\"action\":\"login\",\"email\":\"bob@test.local\",\"method\":\"email-code\"}"));
    MvcResult blocked = advance(null, bob.path("flowId").asText(), code(sentEmailCode()));
    assertThat(blocked.getResponse().getStatus()).isEqualTo(400);
    assertThat(json(blocked).path("reason").asText()).isEqualTo("second-factor-required");

    // The administrator can switch the rule off again.
    MockHttpSession adminAgain = signInWithSms("admin@test.local");
    forceRule(adminAgain, false);
    mvc.perform(get("/api/security/public")).andExpect(jsonPath("$.methods[0]").value("password"));
  }

  private MockHttpSession signInWithSms(String email) throws Exception {
    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    when(delivery.smsAvailable()).thenReturn(true);
    JsonNode first = json(begin(null, "{\"action\":\"login\",\"email\":\"" + email + "\",\"method\":\"email-code\"}"));
    JsonNode second = json(advance(null, first.path("flowId").asText(), code(sentEmailCode())));
    MvcResult ok = advance(null, second.path("flowId").asText(), code(sentSmsCode()));
    return (MockHttpSession) ok.getRequest().getSession(false);
  }

  @Test
  void anAddressAtAnAllowedDomainGetsAnAccountOnlyAfterItsCodeIsEntered() throws Exception {
    jdbc.sql("INSERT INTO app_settings(key, value) VALUES ('access_domains', '[{\"domain\":\"example.org\",\"groups\":[]}]')").update();
    long before = jdbc.sql("SELECT count(*) FROM users").query(Long.class).single();

    JsonNode first = json(begin(null, "{\"action\":\"login\",\"email\":\"new.person@example.org\",\"method\":\"email-code\"}"));
    assertThat(jdbc.sql("SELECT count(*) FROM users").query(Long.class).single()).as("no account before the code").isEqualTo(before);
    assertThat(advance(null, first.path("flowId").asText(), code("000000")).getResponse().getStatus()).as("a wrong code creates nothing")
        .isNotEqualTo(200);
    assertThat(jdbc.sql("SELECT count(*) FROM users").query(Long.class).single()).isEqualTo(before);

    JsonNode again = json(begin(null, "{\"action\":\"login\",\"email\":\"new.person@example.org\",\"method\":\"email-code\"}"));
    MvcResult done = advance(null, again.path("flowId").asText(), code(sentEmailCode()));
    assertThat(json(done).path("result").asText()).isEqualTo("signed-in");
    assertThat(jdbc.sql("SELECT role || ':' || source FROM users WHERE username = 'new.person@example.org'").query(String.class).single())
        .isEqualTo("USER:domain");

    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    begin(null, "{\"action\":\"login\",\"email\":\"someone@other.org\",\"method\":\"email-code\"}");
    org.mockito.Mockito.verify(delivery, org.mockito.Mockito.never()).sendEmail(anyString(), anyString(), anyString());
    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE username = 'someone@other.org'").query(Long.class).single()).isZero();
  }

  @Test
  void aFrozenAccountCannotSignInByAnyMethodAndIsNeverRecreatedByItsDomain() throws Exception {
    settings(aliceId, true, "off", null);
    jdbc.sql("INSERT INTO app_settings(key, value) VALUES ('access_domains', '[{\"domain\":\"test.local\",\"groups\":[]}]')").update();
    MockHttpSession session = login("alice@test.local");
    jdbc.sql("UPDATE users SET frozen = TRUE, session_epoch = session_epoch + 1 WHERE id = :id").param("id", aliceId).update();

    mvc.perform(get("/api/knowledge").session(session)).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"alice@test.local\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isUnauthorized());
    reset(delivery);
    when(delivery.emailAvailable()).thenReturn(true);
    begin(null, "{\"action\":\"login\",\"email\":\"alice@test.local\",\"method\":\"email-code\"}");
    org.mockito.Mockito.verify(delivery, org.mockito.Mockito.never()).sendEmail(anyString(), anyString(), anyString());
    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE lower(username) = 'alice@test.local'").query(Long.class).single()).isEqualTo(1);
  }
}
