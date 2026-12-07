package com.knowledgebridge.auth;

import tools.jackson.databind.JsonNode;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.web.UnavailableException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * Sign-in security flows. Each flow is a short-lived server record (five minutes, five wrong proofs, single use) that
 * walks through the steps of the SPA's flow protocol: password sign-in, then an authenticator code or a passkey when the
 * account asks for a second factor; passkey-first sign-in; and the sensitive changes, which all begin with a fresh
 * password check. E-mail codes, SMS and recovery e-mail need a delivery provider that does not exist yet, so they answer
 * "unavailable" and are never advertised.
 */
@Service
public class SecurityService {
  /** A refused request with its HTTP status and JSON body (401 bodies carry the remaining attempts or the lock). */
  public static final class Denied extends RuntimeException {
    final int status;
    final Map<String, Object> body;

    Denied(int status, Map<String, Object> body) {
      super("denied", null, false, false);
      this.status = status;
      this.body = body;
    }
  }

  static final int FLOW_MINUTES = 5;
  static final int MAX_PROOFS = 5;
  static final int MAX_CODE_PROOFS = 10;
  static final int MAX_KEYS = 20;
  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();

  private final SecurityStore store;
  private final UserRepository users;
  private final PasswordEncoder encoder;
  private final AuthenticationManager manager;
  private final LoginAttempts attempts;
  private final AuditService audit;
  private final SecretCipher cipher;
  private final Passkeys passkeys;
  private final SessionStarter starter;
  private final CodeDelivery delivery;
  private final SecondFactorPolicy secondFactor;
  private final boolean passkeySignIn;
  private String dummyHash;

  static final Pattern PHONE = Pattern.compile("^\\+[1-9]\\d{7,14}$");
  static final Pattern EMAIL = Pattern.compile("^[^@\\s]{1,64}@[^@\\s]{1,189}\\.[^@\\s]{2,}$");
  static final int CODE_MINUTES = 5;
  static final int SENDS_PER_DESTINATION_PER_HOUR = 5;
  static final int SENDS_OVERALL_PER_HOUR = 300;

  public SecurityService(SecurityStore store, UserRepository users, PasswordEncoder encoder, AuthenticationManager manager,
      LoginAttempts attempts, AuditService audit, SecretCipher cipher, Passkeys passkeys, SessionStarter starter,
      CodeDelivery delivery, SecondFactorPolicy secondFactor,
      @org.springframework.beans.factory.annotation.Value("${kb.security.passkey-sign-in:false}") boolean passkeySignIn) {
    this.passkeySignIn = passkeySignIn;
    this.secondFactor = secondFactor;
    this.delivery = delivery;
    this.store = store;
    this.users = users;
    this.encoder = encoder;
    this.manager = manager;
    this.attempts = attempts;
    this.audit = audit;
    this.cipher = cipher;
    this.passkeys = passkeys;
    this.starter = starter;
  }

  public Map<String, Object> publicConfiguration() {
    List<String> methods = new ArrayList<>();
    if (!store.policy().forceEmailMfa()) methods.add("password");
    methods.add("email-code");
    if (passkeySignIn) methods.add("passkey"); // passkeys are a second factor; first-factor use is switched off by default
    List<String> recovery = new ArrayList<>(List.of("backup-code"));
    if (delivery.emailAvailable()) recovery.add("recovery-email");
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("methods", methods);
    out.put("unavailable", delivery.emailAvailable() ? List.of() : List.of("email-code"));
    out.put("recovery", recovery);
    out.put("secondFactorRequired", secondFactor.required());
    out.put("secondFactorEnabled", secondFactor.enabled());
    return out;
  }

  /**
   * The security setup that is still open: authenticator, passkey, recovery e-mail, recovery number and backup codes. Items
   * this server cannot offer (no SMTP, no Twilio) are not counted, so setup can always be finished.
   */
  private List<String> setupMissing(SecurityStore.Profile p, List<SecurityStore.Key> keys, long userId) {
    List<String> missing = new ArrayList<>();
    if (!p.totpEnabled() && secondFactor.enabled()) missing.add("totp");
    if (keys.isEmpty()) missing.add("passkey");
    if (p.recoveryEmail() == null && delivery.emailAvailable()) missing.add("recovery-email");
    if (p.phone() == null && delivery.smsAvailable()) missing.add("phone");
    if (store.backupCodesLeft(userId) == 0) missing.add("backup-codes");
    return missing;
  }

  /** What is still missing before password sign-in may be switched off: passkey, recovery e-mail, recovery number, authenticator. */
  private List<String> missingForPasswordOff(SecurityStore.Profile p, List<SecurityStore.Key> keys) {
    List<String> missing = new ArrayList<>();
    if (keys.isEmpty()) missing.add("passkey");
    if (p.recoveryEmail() == null) missing.add("recovery-email");
    if (p.phone() == null) missing.add("phone");
    if (!p.totpEnabled()) missing.add("totp");
    return missing;
  }

  public Map<String, Object> profile(KbPrincipal user) {
    SecurityStore.Profile p = store.profile(user.id());
    SecurityStore.Policy policy = store.policy();
    List<Map<String, Object>> keys = new ArrayList<>();
    for (SecurityStore.Key key : store.keys(user.id())) {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("id", Long.toString(key.id()));
      row.put("name", key.name());
      row.put("storage", key.storage());
      row.put("createdAt", key.createdAt().toInstant().toString());
      keys.add(row);
    }
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("ownerId", Long.toString(user.id()));
    out.put("revision", Long.toString(p.revision()));
    out.put("passwordEnabled", p.passwordEnabled());
    out.put("emailCodeEnabled", p.emailCodeEnabled());
    out.put("mfa", p.mfa());
    out.put("phone", p.phone());
    out.put("recoveryEmail", p.recoveryEmail());
    out.put("totpEnabled", p.totpEnabled());
    out.put("backupCodes", store.backupCodesLeft(user.id()));
    out.put("secondFactors", secondFactor.methods(p));
    out.put("secondFactorRequired", secondFactor.required());
    out.put("secondFactorEnabled", secondFactor.enabled());
    out.put("secondFactorLocked", secondFactor.locked());
    out.put("secondFactorPassword", secondFactor.locked() || p.secondFactorPassword());
    out.put("secondFactorPasskey", secondFactor.locked() || p.secondFactorPasskey());
    out.put("secondFactorEmail", secondFactor.locked() || p.secondFactorEmail());
    List<String> setupMissing = setupMissing(p, store.keys(user.id()), user.id());
    out.put("setupMissing", setupMissing);
    out.put("setupComplete", setupMissing.isEmpty());
    out.put("remindersEnabled", p.remindersEnabled());
    out.put("smsAvailable", delivery.smsAvailable());
    out.put("emailAvailable", delivery.emailAvailable());
    out.put("devDelivery", delivery.emailDevLog() || delivery.smsDevLog());
    out.put("passwordOffMissing", missingForPasswordOff(p, store.keys(user.id())));
    out.put("passkeys", keys);
    out.put("passkeyRpId", passkeys.rpId());
    out.put("passkeyOrigins", passkeys.allowedOrigins());
    out.put("policy", policyView(policy));
    return out;
  }

  private static Map<String, Object> policyView(SecurityStore.Policy policy) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("revision", Long.toString(policy.revision()));
    out.put("forceEmailMfa", policy.forceEmailMfa());
    out.put("allowSyncedPasskeys", policy.allowSynced());
    out.put("allowHardwareKeys", policy.allowHardware());
    return out;
  }

  // ---------------------------------------------------------------- begin

  public Map<String, Object> begin(JsonNode body, HttpServletRequest request, HttpServletResponse response) {
    String action = text(body, "action");
    if ("login".equals(action)) return login(body, request, response);
    if ("password-by-email".equals(action)) return resetFromSettings(currentUser());
    KbPrincipal user = currentUser();
    // A session opened by a backup code or the recovery e-mail may repair sign-in methods without the lost password.
    boolean recovery = SecuritySetupFilter.recovery(request) > 0;
    validate(user, body, recovery);
    String id = newId();
    store.createFlow(id, user.id(), user.email(), action, "password", body.toString(), null, null, FLOW_MINUTES);
    // A recovery session repairs sign-in methods directly, but it never unlocks sensitive actions without a proof.
    if (recovery && !CONFIRM_IDENTITY.equals(action)) return afterPassword(store.flow(id).orElseThrow(), user, true);
    SecurityStore.Profile profile = store.profile(user.id());
    return confirmStep(id, user, profile, confirmMethods(user, profile, action).get(0), action);
  }

  // ---------------------------------------------------------------- confirming a change (step-up)

  /** Proving who you are again before sensitive actions: a first proof, then the second factor when one is set up. */
  static final String CONFIRM_IDENTITY = "confirm-identity";

  /** Actions that change how someone gets back in. They ask for a second factor after the first proof; adding things does not. */
  private static boolean needsSecondFactor(String action) {
    return List.of("phone", "recovery-email", "remove-method", "backup-codes", "delete-backup-codes", CONFIRM_IDENTITY).contains(action);
  }

  /** Preferences ask for a second factor only when they make sign-in weaker: a second factor switched off, or the password turned off. */
  private static boolean weakens(SecurityStore.Profile p, JsonNode command) {
    boolean[] now = switches(p, command);
    return (p.secondFactorPassword() && !now[0]) || (p.secondFactorPasskey() && !now[1]) || (p.secondFactorEmail() && !now[2])
        || (p.passwordEnabled() && !command.path("passwordEnabled").asBoolean(true));
  }

  /**
   * The ways this person can prove who they are before a change, in sign-in order: password or e-mail code first; the second
   * factor (authenticator, passkey, text message) is asked for after it. A passkey is a first proof only when confirming
   * identity and neither a password nor an e-mail code can be used.
   */
  private List<String> confirmMethods(KbPrincipal user, SecurityStore.Profile profile, String action) {
    List<String> methods = new ArrayList<>();
    if (profile.passwordEnabled() && !store.policy().forceEmailMfa()) methods.add("password");
    if (delivery.emailAvailable()) methods.add("email-code");
    if (methods.isEmpty() && CONFIRM_IDENTITY.equals(action) && !store.keys(user.id()).isEmpty()) methods.add("passkey");
    if (methods.isEmpty()) methods.add("password");
    return methods;
  }

  /** Shows the first proof the person chose, with the other ways listed so they can switch. */
  private Map<String, Object> confirmStep(String id, KbPrincipal user, SecurityStore.Profile profile, String chosen, String action) {
    Map<String, Object> out;
    switch (chosen) {
      case "passkey" -> {
        byte[] challenge = randomBytes(32);
        store.moveFlow(id, "confirm-passkey", challenge, null);
        out = passkeyStep(id, challenge, store.keys(user.id()));
      }
      case "email-code" -> out = sendCode(id, "email", user.email(), user.id(), "confirm-email", "confirm-change");
      default -> {
        store.moveFlow(id, "password", null, null);
        out = step(id, "password");
      }
    }
    List<String> others = new ArrayList<>(confirmMethods(user, profile, action));
    others.remove(chosen);
    if (!others.isEmpty()) out.put("alternatives", others);
    return out;
  }

  /** The first proof was right: ask for the second factor when this kind of change and this proof call for one, else apply. */
  private Map<String, Object> afterConfirmed(SecurityStore.Flow flow, KbPrincipal user, String first) {
    SecurityStore.Profile profile = store.profile(user.id());
    List<String> methods = secondFactor.methods(profile);
    boolean sensitive = "preferences".equals(flow.action()) ? weakens(profile, parse(flow.command())) : needsSecondFactor(flow.action());
    if (sensitive && !methods.isEmpty() && secondFactor.wanted(profile, first)) {
      return confirmSecondFactor(flow.id(), user, profile, methods, methods.get(0));
    }
    return afterPassword(flow, user, false);
  }

  private Map<String, Object> confirmSecondFactor(String id, KbPrincipal user, SecurityStore.Profile profile, List<String> methods,
      String chosen) {
    Map<String, Object> out;
    if ("passkey".equals(chosen)) {
      byte[] challenge = randomBytes(32);
      store.moveFlow(id, "confirm-passkey-2fa", challenge, null);
      out = passkeyStep(id, challenge, store.keys(user.id()));
    } else if ("sms".equals(chosen)) {
      out = sendCode(id, "sms", profile.phone(), user.id(), "confirm-sms", "confirm-change");
    } else {
      store.moveFlow(id, "confirm-code", null, null);
      out = codeStep(id, "confirm-change", null, null);
    }
    List<String> others = new ArrayList<>(methods);
    others.remove(chosen);
    if (!others.isEmpty()) out.put("alternatives", others);
    return out;
  }

  /** "Use something else instead" during a change: another first proof, or the other second factor. */
  private Map<String, Object> switchConfirm(SecurityStore.Flow flow, KbPrincipal user, String to) {
    SecurityStore.Profile profile = store.profile(user.id());
    switch (flow.stage()) {
      case "password", "confirm-passkey", "confirm-email" -> {
        if (!confirmMethods(user, profile, flow.action()).contains(to)) throw new IllegalArgumentException("proof");
        return confirmStep(flow.id(), user, profile, to, flow.action());
      }
      case "confirm-code", "confirm-sms", "confirm-passkey-2fa" -> {
        List<String> methods = secondFactor.methods(profile);
        if (!methods.contains(to)) throw new IllegalArgumentException("proof");
        return confirmSecondFactor(flow.id(), user, profile, methods, to);
      }
      default -> throw new IllegalArgumentException("proof");
    }
  }

  private Map<String, Object> verifyConfirmPasskey(SecurityStore.Flow flow, JsonNode proof, KbPrincipal user) {
    SecurityStore.Key key = store.keyByCredential(decode(proof, "rawId")).orElse(null);
    if (key == null || key.userId() != user.id()) throw fail(flow);
    var count = passkeys.verifyAssertion(flow.challenge(), key.stored(), decode(proof, "clientDataJSON"),
        decode(proof, "authenticatorData"), decode(proof, "signature"));
    if (count.isEmpty()) throw fail(flow);
    store.setSignCount(key.id(), count.get());
    return afterConfirmed(flow, user, "passkey");
  }

  private Map<String, Object> verifyPasskeySecondFactor(SecurityStore.Flow flow, JsonNode proof, HttpServletRequest request,
      HttpServletResponse response) {
    SecurityStore.Key key = store.keyByCredential(decode(proof, "rawId")).orElse(null);
    if (key == null || flow.userId() == null || key.userId() != flow.userId()) throw fail(flow);
    var count = passkeys.verifyAssertion(flow.challenge(), key.stored(), decode(proof, "clientDataJSON"),
        decode(proof, "authenticatorData"), decode(proof, "signature"));
    if (count.isEmpty()) throw fail(flow);
    store.setSignCount(key.id(), count.get());
    return signIn(flow, flow.userId(), request, response);
  }

  private Map<String, Object> verifyConfirmPasskeySecondFactor(SecurityStore.Flow flow, JsonNode proof, KbPrincipal user) {
    SecurityStore.Key key = store.keyByCredential(decode(proof, "rawId")).orElse(null);
    if (key == null || key.userId() != user.id()) throw fail(flow);
    var count = passkeys.verifyAssertion(flow.challenge(), key.stored(), decode(proof, "clientDataJSON"),
        decode(proof, "authenticatorData"), decode(proof, "signature"));
    if (count.isEmpty()) throw fail(flow);
    store.setSignCount(key.id(), count.get());
    return afterPassword(flow, user, false);
  }

  private Map<String, Object> verifyConfirmCode(SecurityStore.Flow flow, String value, KbPrincipal user) {
    byte[] stored = store.profile(user.id()).totpSecret();
    if (stored == null) throw fail(flow);
    byte[] secret = Base64.getDecoder().decode(decrypt(stored, user.id()));
    long step = Totp.match(secret, value, secondFactor.nowSeconds(), secondFactor.totpGraceSeconds());
    if (step < 0 || !store.acceptTotpStep(user.id(), step)) throw fail(flow);
    return afterPassword(flow, user, false);
  }

  private Map<String, Object> verifyConfirmDelivered(SecurityStore.Flow flow, String value, KbPrincipal user) {
    byte[] expected = flow.secret();
    if (expected == null || value.length() < 6 || value.length() > 8 || !MessageDigest.isEqual(expected, codeHash(flow.id(), value))) {
      throw fail(flow);
    }
    return "confirm-email".equals(flow.stage()) ? afterConfirmed(flow, user, "email-code") : afterPassword(flow, user, false);
  }

  // ---------------------------------------------------------------- send the code again

  private static final int RESEND_COOLDOWN_MINUTES = 1;

  /**
   * "Send a new code": a fresh code replaces the old one (which stops working) and goes to the same place. One request per
   * minute per destination, inside the normal hourly send limits. Flows that never sent anything (unknown accounts) answer the
   * same way without sending.
   */
  private Map<String, Object> resend(SecurityStore.Flow flow, KbPrincipal sessionUser) {
    String stage = flow.stage();
    if (!List.of("email-code", "sms-code", "confirm-email", "confirm-sms").contains(stage)) throw new IllegalArgumentException("proof");
    boolean sms = stage.endsWith("sms-code") || stage.equals("confirm-sms");
    String channel = sms ? "sms" : "email";
    JsonNode command = parse(flow.command());
    String purpose = switch (flow.action()) {
      case "phone", "recovery-email" -> "verify-contact";
      case "recover" -> "recover";
      case "reset" -> "reset";
      case "login" -> "sign-in";
      default -> "confirm-change";
    };
    if (flow.userId() == null) { // unknown account: nothing to send, same screen
      return codeStep(flow.id(), channel, purpose, "recover".equals(flow.action()) ? null : mask(channel, flow.email()), null, null);
    }
    SecurityStore.Profile profile = store.profile(flow.userId());
    KbPrincipal owner = sessionUser != null ? sessionUser : users.findById(flow.userId()).filter(KbPrincipal::enabled).orElse(null);
    if (owner == null) throw fail(flow);
    String destination = switch (flow.action()) {
      case "phone", "recovery-email" -> text(command, "value").trim();
      case "recover" -> profile.recoveryEmail();
      default -> sms ? profile.phone() : owner.email();
    };
    if (destination == null || destination.isBlank()) throw new Rejected("expired");
    String key = hex(sha256((channel + ":" + destination.toLowerCase(java.util.Locale.ROOT)).getBytes(StandardCharsets.UTF_8)));
    if (store.recentSends(key, RESEND_COOLDOWN_MINUTES) > 0) throw new Rejected("resend-too-soon");
    return sendCode(flow.id(), channel, destination, flow.userId(), stage, purpose, !"recover".equals(flow.action()));
  }

  private Map<String, Object> login(JsonNode body, HttpServletRequest request, HttpServletResponse response) {
    String email = text(body, "email").trim();
    if (email.isEmpty() || email.length() > 254) throw new IllegalArgumentException("email");
    String method = text(body, "method");
    if (attempts.isLocked(email)) throw locked();
    if ("email-code".equals(method)) return emailLogin(email);
    if ("backup-code".equals(method) || "recovery-email".equals(method)) return recoveryBegin(email, method);
    if ("password-reset".equals(method)) return resetBegin(email);
    if ("passkey".equals(method)) {
      if (!passkeySignIn) throw new IllegalArgumentException("method");
      // Discoverable credentials: the browser lists the passkeys for this site, so the response never depends on
      // whether the address is an account.
      byte[] challenge = randomBytes(32);
      String id = newId();
      store.createFlow(id, null, email, "login", "passkey", "{\"method\":\"passkey\"}", challenge, null, FLOW_MINUTES);
      return passkeyStep(id, challenge, List.of());
    }
    if (!"password".equals(method)) throw new IllegalArgumentException("method");
    String password = text(body, "password");
    if (password.isEmpty() || password.length() > 128) throw new IllegalArgumentException("password");
    Authentication authentication;
    try {
      authentication = manager.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(email, password));
    } catch (AuthenticationException e) {
      throw failedLogin(email);
    }
    KbPrincipal principal = (KbPrincipal) authentication.getPrincipal();
    SecurityStore.Profile profile = store.profile(principal.id());
    if (!profile.passwordEnabled() || store.policy().forceEmailMfa()) throw failedLogin(email);
    return afterFirstFactor(null, principal, authentication, "password", request, response);
  }

  /**
   * Whatever the first factor was (password, e-mail code or passkey), the second factor always follows: an authenticator
   * code or an SMS code. A person with neither yet gets a session that can only set one up.
   */
  /** Single sign-on proved the address: it counts as the first factor, and this server's second-factor rules still apply. */
  public Map<String, Object> afterSingleSignOn(KbPrincipal principal, HttpServletRequest request, HttpServletResponse response) {
    if (attempts.isLocked(principal.email())) throw locked();
    return afterFirstFactor(null, principal, null, "sso", request, response);
  }

  private Map<String, Object> afterFirstFactor(SecurityStore.Flow flow, KbPrincipal principal, Authentication authentication,
      String first, HttpServletRequest request, HttpServletResponse response) {
    SecurityStore.Profile profile = store.profile(principal.id());
    List<String> methods = secondFactor.methods(profile);
    if (!secondFactor.wanted(profile, first)) {
      // This person switched the second factor off for this way of signing in (Settings > Security).
      if (flow != null) store.deleteFlow(flow.id());
      if (authentication != null) starter.start(principal, authentication, request, response);
      else starter.start(principal, request, response);
      return complete("signed-in");
    }
    if (methods.isEmpty()) {
      if (flow != null) store.deleteFlow(flow.id());
      if (store.policy().forceEmailMfa() && !secondFactor.required()) throw new Rejected("second-factor-required");
      if (authentication != null) starter.start(principal, authentication, request, response);
      else starter.start(principal, request, response);
      return complete("signed-in");
    }
    return secondFactorStep(flow == null ? newId() : flow.id(), flow != null, principal, profile, methods, methods.get(0), first);
  }

  private Map<String, Object> secondFactorStep(String id, boolean exists, KbPrincipal principal, SecurityStore.Profile profile,
      List<String> methods, String chosen, String first) {
    String command = "{\"method\":\"" + first + "\"}";
    Map<String, Object> out;
    if ("passkey".equals(chosen)) {
      byte[] challenge = randomBytes(32);
      if (exists) store.moveFlow(id, "passkey-2fa", challenge, null);
      else store.createFlow(id, principal.id(), principal.email(), "login", "passkey-2fa", command, challenge, null, FLOW_MINUTES);
      out = passkeyStep(id, challenge, store.keys(principal.id()));
    } else if ("sms".equals(chosen)) {
      if (!exists) store.createFlow(id, principal.id(), principal.email(), "login", "sms-code", command, null, null, FLOW_MINUTES);
      out = sendCode(id, "sms", profile.phone(), principal.id(), "sms-code", "sign-in");
    } else {
      if (exists) store.moveFlow(id, "code", null, null);
      else store.createFlow(id, principal.id(), principal.email(), "login", "code", command, null, null, FLOW_MINUTES);
      out = codeStep(id, "sign-in", null, null);
    }
    List<String> others = new ArrayList<>(methods);
    others.remove(chosen);
    if (!others.isEmpty()) out.put("alternatives", others);
    return out;
  }

  // ---------------------------------------------------------------- password reset by e-mail

  /** "Forgot password": a code goes to the account's own address. Unknown addresses get an identical, unwinnable flow. */
  private Map<String, Object> resetBegin(String email) {
    if (!delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
    KbPrincipal user = users.findByEmail(email).filter(KbPrincipal::enabled).orElse(null);
    String id = newId();
    if (user == null) {
      store.createFlow(id, null, email, "reset", "email-code", "{\"method\":\"password-reset\"}", null, randomBytes(32), FLOW_MINUTES);
      store.recordSend("email", reserve("email", email, id));
      return codeStep(id, "email", "reset", mask("email", email), null, null);
    }
    store.createFlow(id, user.id(), user.email(), "reset", "email-code", "{\"method\":\"password-reset\"}", null, null, FLOW_MINUTES);
    return sendCode(id, "email", user.email(), user.id(), "email-code", "reset");
  }

  /** From Settings: the signed-in person asks for the same e-mail code instead of typing the old password. */
  private Map<String, Object> resetFromSettings(KbPrincipal user) {
    if (!delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
    String id = newId();
    store.createFlow(id, user.id(), user.email(), "reset", "email-code", "{\"method\":\"password-reset\"}", null, null, FLOW_MINUTES);
    return sendCode(id, "email", user.email(), user.id(), "email-code", "reset");
  }

  /** The code was right: the flow now accepts one new password, checked against the password rules. */
  private Map<String, Object> setNewPassword(SecurityStore.Flow flow, String value) {
    KbPrincipal user = flow.userId() == null ? null : users.findById(flow.userId()).filter(KbPrincipal::enabled).orElse(null);
    if (user == null) throw fail(flow);
    String violation = PasswordPolicy.violation(value, user.email());
    if (violation != null) throw new Rejected(violation); // the flow stays open so the person can try another password
    users.setPassword(user.id(), encoder.encode(value)); // also ends every session of this account
    store.deleteFlow(flow.id());
    audit.record(user.id(), "security.password.reset-by-email", user.email(), null);
    return complete("updated");
  }

  // ---------------------------------------------------------------- recovery

  /** Starts recovery by backup code or by a code sent to the recovery e-mail. Unknown accounts get an identical flow. */
  private Map<String, Object> recoveryBegin(String email, String method) {
    KbPrincipal user = users.findByEmail(email).filter(KbPrincipal::enabled).orElse(null);
    String id = newId();
    if ("backup-code".equals(method)) {
      boolean eligible = user != null && store.backupCodesLeft(user.id()) > 0;
      store.createFlow(id, eligible ? user.id() : null, email, "recover", "backup-code", "{\"method\":\"backup-code\"}", null, null, FLOW_MINUTES);
      return codeStep(id, "backup", "recover", null, null, null);
    }
    if (!delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
    String recoveryAddress = user == null ? null : store.profile(user.id()).recoveryEmail();
    if (recoveryAddress == null) {
      // Same send limits and the same screen as a real account, so nothing reveals whether the address has one.
      store.createFlow(id, null, email, "recover", "email-code", "{\"method\":\"recovery-email\"}", null, randomBytes(32), FLOW_MINUTES);
      store.recordSend("email", reserve("email", email, id));
      return codeStep(id, "email", "recover", null, null, null);
    }
    store.createFlow(id, user.id(), user.email(), "recover", "email-code", "{\"method\":\"recovery-email\"}", null, null, FLOW_MINUTES);
    return sendCode(id, "email", recoveryAddress, user.id(), "email-code", "recover", false);
  }

  private Map<String, Object> verifyBackupCode(SecurityStore.Flow flow, String value, HttpServletRequest request,
      HttpServletResponse response) {
    if (dummyHash == null) dummyHash = encoder.encode("not-a-real-backup-code");
    boolean usable = flow.userId() != null && BackupCodes.looksValid(value);
    String code = BackupCodes.normalize(value);
    if (!usable) {
      encoder.matches(code, dummyHash); // keep the time of a wrong code and of an unknown account alike
      throw fail(flow);
    }
    for (SecurityStore.BackupCode candidate : store.unusedBackupCodes(flow.userId())) {
      if (encoder.matches(code, candidate.hash())) {
        if (!store.spendBackupCode(candidate.id())) throw fail(flow);
        return recoveryGranted(flow, flow.userId(), "backup code", request, response);
      }
    }
    throw fail(flow);
  }

  /** A verified recovery step: every other session ends and this one may only repair sign-in methods for a while. */
  private Map<String, Object> recoveryGranted(SecurityStore.Flow flow, long userId, String how, HttpServletRequest request,
      HttpServletResponse response) {
    KbPrincipal principal = users.findById(userId).filter(KbPrincipal::enabled).orElse(null);
    if (principal == null) throw fail(flow);
    store.deleteFlow(flow.id());
    users.endSessions(userId);
    attempts.clear(principal.email());
    KbPrincipal fresh = users.findById(userId).orElseThrow();
    starter.startRecovery(fresh, request, response);
    audit.record(userId, "security.recovery.used", fresh.email(), how);
    notifyRecovery(fresh, how);
    return complete("recovery");
  }

  private void notifyRecovery(KbPrincipal user, String how) {
    if (!delivery.emailAvailable()) return;
    String body = "Your KnowledgeBridge account was opened in recovery mode using a " + how + ". All other sessions were signed out. "
        + "If this was not you, sign in and change your sign-in methods, or ask an administrator to reset them.";
    try {
      delivery.sendEmail(user.email(), "Recovery used on your KnowledgeBridge account", body);
      String recoveryAddress = store.profile(user.id()).recoveryEmail();
      if (recoveryAddress != null && !recoveryAddress.equalsIgnoreCase(user.email())) {
        delivery.sendEmail(recoveryAddress, "Recovery used on your KnowledgeBridge account", body);
      }
    } catch (CodeDelivery.DeliveryFailed e) {
      // The notice is best effort; recovery itself has already been audited.
    }
  }

  /** Checks a requested change against current state; used when it is requested and again when it is applied. */
  private void validate(KbPrincipal user, JsonNode body, boolean recovery) {
    String action = text(body, "action");
    SecurityStore.Profile p = store.profile(user.id());
    switch (action) {
      case "phone" -> {
        sameRevision(p, body);
        if (!delivery.smsAvailable()) throw new UnavailableException("SMS delivery is not configured", null);
        if (!PHONE.matcher(text(body, "value")).matches()) throw new IllegalArgumentException("phone");
      }
      case "recovery-email" -> {
        sameRevision(p, body);
        if (!delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
        String address = text(body, "value").trim();
        if (address.length() > 254 || !EMAIL.matcher(address).matches()) throw new IllegalArgumentException("recovery-email");
      }
      case "totp" -> {
        sameRevision(p, body);
        if (p.totpEnabled()) throw new Rejected("totp-exists");
        if (!cipher.available()) throw new UnavailableException("secret storage is not configured", null);
      }
      case "preferences" -> {
        sameRevision(p, body);
        String mfa = text(body, "mfa");
        if (!body.path("passwordEnabled").isBoolean() || !body.path("emailCodeEnabled").isBoolean()) throw new IllegalArgumentException("preferences");
        boolean emailCodes = body.path("emailCodeEnabled").asBoolean();
        if (emailCodes && !delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
        // The second factor is an authenticator code or an SMS code. Anything else keeps the current preference.
        if ("sms".equals(mfa)) {
          if (!delivery.smsAvailable()) throw new UnavailableException("SMS delivery is not configured", null);
          if (p.phone() == null) throw new Rejected("method-not-ready");
        }
        if ("totp".equals(mfa) && !p.totpEnabled()) throw new Rejected("method-not-ready");
        boolean[] switches = switches(p, body);
        if (secondFactor.locked() && !(switches[0] && switches[1] && switches[2])) throw new Rejected("second-factor-locked");
        if (!switches[3] && !setupMissing(p, store.keys(user.id()), user.id()).isEmpty()) throw new Rejected("setup-incomplete");
        // Passwords may only go once every other way back in exists: passkey, recovery e-mail, recovery number, authenticator.
        if (!body.path("passwordEnabled").asBoolean() && !store.policy().forceEmailMfa()
            && !missingForPasswordOff(p, store.keys(user.id())).isEmpty()) {
          throw new Rejected("password-off-needs-setup");
        }
      }
      case "backup-codes", "delete-backup-codes" -> sameRevision(p, body);
      case "new-password" -> {
        if (!recovery) throw new Rejected("recovery-only");
        String violation = PasswordPolicy.violation(text(body, "value"), user.email());
        if (violation != null) throw new Rejected(violation);
      }
      case "register-passkey" -> {
        sameRevision(p, body);
        String name = text(body, "name").trim();
        String storage = text(body, "storage");
        if (name.isEmpty() || name.length() > 80 || !List.of("synced", "hardware").contains(storage)) {
          throw new IllegalArgumentException("passkey");
        }
        allowed(storage);
        if (store.keys(user.id()).size() >= MAX_KEYS) throw new Rejected("passkey-limit");
      }
      case "remove-method" -> {
        sameRevision(p, body);
        switch (text(body, "method")) {
          case "totp" -> {
            if (!p.totpEnabled()) throw new Rejected("method-not-ready");
            guardRemoval(user, p, recovery, "totp");
          }
          case "passkey" -> {
            long keyId = number(body, "credentialId");
            List<SecurityStore.Key> keys = store.keys(user.id());
            if (keys.stream().noneMatch(k -> k.id() == keyId)) throw new Rejected("method-not-ready");
            if (keys.size() == 1) guardRemoval(user, p, recovery, "passkey");
          }
          case "phone" -> {
            if (p.phone() == null) throw new Rejected("method-not-ready");
            guardRemoval(user, p, recovery, "phone");
          }
          case "recovery-email" -> {
            if (p.recoveryEmail() == null) throw new Rejected("method-not-ready");
            guardRemoval(user, p, recovery, "recovery-email");
          }
          default -> throw new IllegalArgumentException("method");
        }
      }
      case CONFIRM_IDENTITY -> {
        // Nothing to check: the proofs that follow are the whole request.
      }
      case "workspace-policy" -> {
        if (!user.isAdmin()) throw new Denied(403, Map.of("code", "forbidden"));
        JsonNode policy = body.path("policy");
        if (!Long.toString(store.policy().revision()).equals(policy.path("revision").asText())) throw new Rejected("stale-security");
        if (policy.path("forceEmailMfa").asBoolean(false) && !store.policy().forceEmailMfa()) {
          if (!delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
          // Turning the rule on must not lock anyone out: everyone needs a second factor first.
          if (store.peopleWithoutSecondFactor() > 0) throw new Rejected("users-without-second-factor");
        }
        if (!policy.path("allowSyncedPasskeys").isBoolean() || !policy.path("allowHardwareKeys").isBoolean()
            || !(policy.path("allowSyncedPasskeys").asBoolean() || policy.path("allowHardwareKeys").asBoolean())) {
          throw new Rejected("passkey-policy");
        }
      }
      default -> throw new IllegalArgumentException("action");
    }
  }

  /**
   * Outside recovery, a method may not be removed while something depends on it: passkey-only sign-in needs all four
   * methods, and a workspace that requires a second factor needs at least one left. Recovery sessions may remove
   * anything (the old methods are the point), and the invariant is restored afterwards (see {@link #apply}).
   */
  private void guardRemoval(KbPrincipal user, SecurityStore.Profile p, boolean recovery, String method) {
    if (recovery) return;
    if (!p.passwordEnabled()) throw new Rejected("needed-for-passkey-sign-in");
    // Removing the last second factor is allowed after the person has proved who they are (password, passkey or e-mail code,
    // then their current second factor). The next page load then asks them to set a new one up, so nobody is locked out.
  }

  /** The four optional switches of a preferences request, falling back to what is stored: password, passkey, e-mail, reminders. */
  private static boolean[] switches(SecurityStore.Profile p, JsonNode body) {
    return new boolean[] {
        body.path("secondFactorPassword").isBoolean() ? body.path("secondFactorPassword").asBoolean() : p.secondFactorPassword(),
        body.path("secondFactorPasskey").isBoolean() ? body.path("secondFactorPasskey").asBoolean() : p.secondFactorPasskey(),
        body.path("secondFactorEmail").isBoolean() ? body.path("secondFactorEmail").asBoolean() : p.secondFactorEmail(),
        body.path("remindersEnabled").isBoolean() ? body.path("remindersEnabled").asBoolean() : p.remindersEnabled()};
  }

  private void sameRevision(SecurityStore.Profile profile, JsonNode body) {
    if (!Long.toString(profile.revision()).equals(text(body, "revision"))) throw new Rejected("stale-security");
  }

  private void allowed(String storage) {
    SecurityStore.Policy policy = store.policy();
    if ("synced".equals(storage) ? !policy.allowSynced() : !policy.allowHardware()) throw new Rejected("passkey-kind-not-allowed");
  }

  // -------------------------------------------------------------- advance

  public Map<String, Object> advance(String flowId, JsonNode proof, HttpServletRequest request, HttpServletResponse response) {
    SecurityStore.Flow flow = store.flow(flowId).orElseThrow(() -> new Rejected("expired"));
    boolean login = "login".equals(flow.action());
    // Sign-in and recovery flows run before any session exists; the flow id is their capability.
    boolean anonymous = login || "recover".equals(flow.action()) || "reset".equals(flow.action());
    KbPrincipal user = null;
    if (!anonymous) {
      user = currentUser();
      if (flow.userId() == null || flow.userId() != user.id()) throw new Denied(403, Map.of("code", "forbidden"));
    }
    String kind = text(proof, "kind");
    if ("switch".equals(kind) && login && flow.userId() != null && List.of("code", "sms-code", "passkey-2fa").contains(flow.stage())) {
      return switchSecondFactor(flow, text(proof, "to"));
    }
    if ("switch".equals(kind) && !anonymous) return switchConfirm(flow, user, text(proof, "to"));
    if ("resend".equals(kind)) return resend(flow, user);
    switch (flow.stage()) {
      case "passkey-2fa" -> {
        if (!"credential".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyPasskeySecondFactor(flow, proof, request, response);
      }
      case "confirm-passkey-2fa" -> {
        if (!"credential".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyConfirmPasskeySecondFactor(flow, proof, user);
      }
      case "confirm-passkey" -> {
        if (!"credential".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyConfirmPasskey(flow, proof, user);
      }
      case "confirm-email", "confirm-sms" -> {
        if (!"code".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyConfirmDelivered(flow, text(proof, "value"), user);
      }
      case "confirm-code" -> {
        if (!"code".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyConfirmCode(flow, text(proof, "value"), user);
      }
      case "backup-code" -> {
        if (!"code".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyBackupCode(flow, text(proof, "value"), request, response);
      }
      case "new-password" -> {
        if (!"new-password".equals(kind)) throw new IllegalArgumentException("proof");
        return setNewPassword(flow, text(proof, "value"));
      }
      case "password" -> {
        if (!"password".equals(kind)) throw new IllegalArgumentException("proof");
        String given = text(proof, "value");
        if (given.isEmpty() || given.length() > 128 || !encoder.matches(given, users.passwordHash(user.id()))) throw fail(flow);
        return afterConfirmed(flow, user, "password");
      }
      case "code" -> {
        if (!"code".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyCode(flow, text(proof, "value"), user, request, response);
      }
      case "email-code", "sms-code" -> {
        if (!"code".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyDelivered(flow, text(proof, "value"), user, request, response);
      }
      case "passkey" -> {
        if (!"credential".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyAssertion(flow, proof, request, response);
      }
      case "register-passkey" -> {
        if (!"credential".equals(kind)) throw new IllegalArgumentException("proof");
        return verifyRegistration(flow, proof, user);
      }
      default -> throw new IllegalArgumentException("stage");
    }
  }

  private Map<String, Object> switchSecondFactor(SecurityStore.Flow flow, String to) {
    SecurityStore.Profile profile = store.profile(flow.userId());
    List<String> methods = secondFactor.methods(profile);
    KbPrincipal principal = users.findById(flow.userId()).filter(KbPrincipal::enabled).orElse(null);
    if (principal == null || !methods.contains(to)) throw new IllegalArgumentException("proof");
    return secondFactorStep(flow.id(), true, principal, profile, methods, to, "switch");
  }

  private Map<String, Object> afterPassword(SecurityStore.Flow flow, KbPrincipal user, boolean recovery) {
    JsonNode command = parse(flow.command());
    validate(user, command, recovery);
    switch (flow.action()) {
      case "totp" -> {
        byte[] secret = Totp.newSecret();
        byte[] encrypted = encrypt(Base64.getEncoder().encodeToString(secret), user.id());
        store.moveFlow(flow.id(), "code", null, encrypted);
        String uri = Totp.uri(secret, user.email());
        return codeStep(flow.id(), "verify-authenticator", Totp.qrDataUri(uri), Totp.base32(secret));
      }
      case "phone" -> {
        return sendCode(flow.id(), "sms", text(command, "value"), user.id(), "sms-code", "verify-contact");
      }
      case "recovery-email" -> {
        return sendCode(flow.id(), "email", text(command, "value").trim(), user.id(), "email-code", "verify-contact");
      }
      case "register-passkey" -> {
        byte[] challenge = randomBytes(32);
        store.moveFlow(flow.id(), "register-passkey", challenge, null);
        return creationStep(flow.id(), challenge, user, command.path("storage").asText());
      }
      case CONFIRM_IDENTITY -> {
        // Proven again: open the window in which sensitive actions run without asking (the same one a typed password opens).
        store.deleteFlow(flow.id());
        var attributes = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        var session = attributes instanceof org.springframework.web.context.request.ServletRequestAttributes servlet
            ? servlet.getRequest().getSession(false) : null;
        if (session == null) throw new Denied(401, Map.of("code", "unauthenticated"));
        StepUpFilter.grant(session, System.currentTimeMillis());
        audit.record(user.id(), "step-up", user.email(), "confirmed");
        return complete("updated");
      }
      case "backup-codes" -> {
        List<String> codes = BackupCodes.generate();
        store.replaceBackupCodes(user.id(), codes.stream().map(c -> encoder.encode(BackupCodes.normalize(c))).toList());
        store.deleteFlow(flow.id());
        audit.record(user.id(), "security.backup-codes.generated", user.email(), codes.size() + " codes");
        Map<String, Object> out = complete("updated");
        out.put("backupCodes", codes);
        return out;
      }
      default -> {
        apply(user, command, recovery);
        store.deleteFlow(flow.id());
        return complete("updated");
      }
    }
  }

  private void apply(KbPrincipal user, JsonNode command, boolean recovery) {
    switch (text(command, "action")) {
      case "preferences" -> {
        SecurityStore.Profile before = store.profile(user.id());
        String mfa = List.of("totp", "sms").contains(text(command, "mfa")) ? text(command, "mfa") : before.mfa();
        store.setPreferences(user.id(), command.path("passwordEnabled").asBoolean(), command.path("emailCodeEnabled").asBoolean(), mfa);
        boolean[] switches = switches(before, command);
        store.setSecondFactorSwitches(user.id(), switches[0], switches[1], switches[2], switches[3]);
        if (before.secondFactorPassword() != switches[0] || before.secondFactorPasskey() != switches[1] || before.secondFactorEmail() != switches[2]) {
          audit.record(user.id(), "security.second-factor-switches", user.email(), "after-password=" + switches[0] + ", after-passkey=" + switches[1] + ", after-email=" + switches[2]);
        }
        audit.record(user.id(), "security.preferences", user.email(), "mfa=" + text(command, "mfa")
            + ", password=" + command.path("passwordEnabled").asBoolean() + ", emailCodes=" + command.path("emailCodeEnabled").asBoolean());
      }
      case "delete-backup-codes" -> {
        int removed = store.deleteBackupCodes(user.id());
        audit.record(user.id(), "security.backup-codes.deleted", user.email(), removed + " codes");
      }
      case "new-password" -> {
        users.setPassword(user.id(), encoder.encode(text(command, "value")));
        attempts.clear(user.email());
        audit.record(user.id(), "security.password.reset-in-recovery", user.email(), null);
      }
      case "remove-method" -> {
        if ("phone".equals(text(command, "method"))) {
          store.clearPhone(user.id());
          audit.record(user.id(), "security.phone.removed", user.email(), null);
        } else if ("recovery-email".equals(text(command, "method"))) {
          store.clearRecoveryEmail(user.id());
          audit.record(user.id(), "security.recovery-email.removed", user.email(), null);
        } else if ("totp".equals(text(command, "method"))) {
          store.disableTotp(user.id());
          audit.record(user.id(), "security.totp.removed", user.email(), null);
        } else {
          store.deleteKey(user.id(), number(command, "credentialId"));
          audit.record(user.id(), "security.passkey.removed", user.email(), null);
        }
        // A recovery session may remove anything; password sign-in then comes back on if passkey-only is no longer possible.
        SecurityStore.Profile after = store.profile(user.id());
        if (!after.passwordEnabled() && !missingForPasswordOff(after, store.keys(user.id())).isEmpty()) {
          store.setPreferences(user.id(), true, after.emailCodeEnabled(), after.mfa());
        }
      }
      case "workspace-policy" -> {
        JsonNode policy = command.path("policy");
        store.setPolicy(policy.path("allowSyncedPasskeys").asBoolean(), policy.path("allowHardwareKeys").asBoolean(),
            policy.path("forceEmailMfa").asBoolean());
        audit.record(user.id(), "security.policy", "workspace", "synced=" + policy.path("allowSyncedPasskeys").asBoolean()
            + ", hardware=" + policy.path("allowHardwareKeys").asBoolean() + ", emailMfa=" + policy.path("forceEmailMfa").asBoolean());
      }
      default -> throw new IllegalArgumentException("action");
    }
  }

  private Map<String, Object> verifyCode(SecurityStore.Flow flow, String value, KbPrincipal sessionUser,
      HttpServletRequest request, HttpServletResponse response) {
    if (flow.userId() == null) throw fail(flow);
    long userId = flow.userId();
    boolean setup = "totp".equals(flow.action());
    byte[] stored = setup ? flow.secret() : store.profile(userId).totpSecret();
    if (stored == null) throw fail(flow);
    byte[] secret = Base64.getDecoder().decode(decrypt(stored, userId));
    long now = secondFactor.nowSeconds();
    long step = setup ? Totp.matchEnrollment(secret, value, now) : Totp.match(secret, value, now, secondFactor.totpGraceSeconds());
    if (step < 0) throw fail(flow);
    if (setup) {
      // A code from the next period is fine for pairing, but the stored "last used" step never runs ahead of the clock.
      store.enableTotp(userId, stored, Math.min(step, Totp.stepAt(now)));
      store.deleteFlow(flow.id());
      audit.record(userId, "security.totp.enabled", sessionUser.email(), null);
      return complete("updated");
    }
    if (!store.acceptTotpStep(userId, step)) throw fail(flow);
    return signIn(flow, userId, request, response);
  }

  private Map<String, Object> verifyAssertion(SecurityStore.Flow flow, JsonNode proof, HttpServletRequest request,
      HttpServletResponse response) {
    SecurityStore.Key key = store.keyByCredential(decode(proof, "rawId")).orElse(null);
    if (key == null) throw fail(flow);
    if (flow.userId() != null && flow.userId() != key.userId()) throw fail(flow);
    if (flow.userId() == null) {
      KbPrincipal owner = users.findById(key.userId()).orElse(null);
      if (owner == null || !owner.email().equalsIgnoreCase(flow.email())) throw fail(flow);
    }
    var count = passkeys.verifyAssertion(flow.challenge(), key.stored(), decode(proof, "clientDataJSON"),
        decode(proof, "authenticatorData"), decode(proof, "signature"));
    if (count.isEmpty()) throw fail(flow);
    store.setSignCount(key.id(), count.get());
    KbPrincipal owner = users.findById(key.userId()).filter(KbPrincipal::enabled).orElse(null);
    if (owner == null) throw fail(flow);
    if (flow.userId() == null) store.bindFlowUser(flow.id(), key.userId());
    // A passkey is a first factor: the authenticator or SMS code still follows.
    return afterFirstFactor(flow, owner, null, "passkey", request, response);
  }

  private Map<String, Object> signIn(SecurityStore.Flow flow, long userId, HttpServletRequest request, HttpServletResponse response) {
    KbPrincipal principal = users.findById(userId).filter(KbPrincipal::enabled).orElse(null);
    if (principal == null) throw fail(flow);
    store.deleteFlow(flow.id());
    starter.start(principal, request, response);
    return complete("signed-in");
  }

  private Map<String, Object> verifyRegistration(SecurityStore.Flow flow, JsonNode proof, KbPrincipal user) {
    JsonNode command = parse(flow.command());
    var registered = passkeys.verifyRegistration(flow.challenge(), decode(proof, "clientDataJSON"), decode(proof, "attestationObject"));
    if (registered.isEmpty()) {
      if (store.failFlow(flow.id()) >= MAX_PROOFS) store.deleteFlow(flow.id());
      throw new Rejected("passkey-invalid");
    }
    String requested = command.path("storage").asText();
    String actual = registered.get().backupEligible() ? "synced" : "hardware";
    if ("hardware".equals(requested) && "synced".equals(actual)) throw new Rejected("passkey-not-hardware");
    allowed(actual);
    try {
      store.addKey(user.id(), registered.get(), command.path("name").asText().trim(), actual);
    } catch (DuplicateKeyException e) {
      throw new Rejected("passkey-exists");
    }
    store.deleteFlow(flow.id());
    audit.record(user.id(), "security.passkey.added", user.email(), actual);
    return complete("updated");
  }

  public void cancel(String flowId) {
    store.flow(flowId).ifPresent(flow -> {
      if (!"login".equals(flow.action()) && !"recover".equals(flow.action()) && !"reset".equals(flow.action())) {
        KbPrincipal user = currentUser();
        if (flow.userId() == null || flow.userId() != user.id()) throw new Denied(403, Map.of("code", "forbidden"));
      }
      store.deleteFlow(flowId);
    });
  }

  // ------------------------------------------------------- delivered codes (e-mail and SMS)

  /** Allowed e-mail domains for self-service access; absent in unit tests. */
  private com.knowledgebridge.access.AccessDomains domains;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setDomains(com.knowledgebridge.access.AccessDomains domains) {
    this.domains = domains;
  }

  /**
   * Sign-in with a code sent to the account's address. Unknown or ineligible addresses get an identical, unwinnable flow.
   * An address at an allowed domain that has no account yet gets a real code; the account is created only once that code
   * is entered, so it proves the person owns the address.
   */
  private Map<String, Object> emailLogin(String email) {
    if (!delivery.emailAvailable()) throw new UnavailableException("e-mail delivery is not configured", null);
    KbPrincipal user = users.findByEmail(email).filter(KbPrincipal::enabled).orElse(null);
    boolean eligible = user != null && (store.profile(user.id()).emailCodeEnabled() || store.policy().forceEmailMfa());
    String id = newId();
    if (user == null && domains != null && domains.canProvision(email)) {
      store.createFlow(id, null, email, "login", "email-code", "{\"method\":\"email-code\",\"provision\":true}", null, null, FLOW_MINUTES);
      return sendCode(id, "email", email, 0L, "email-code", "sign-in");
    }
    if (!eligible) {
      // Counted against the same send limits as a real account, so the limit does not reveal which addresses exist.
      store.createFlow(id, null, email, "login", "email-code", "{\"method\":\"email-code\"}", null, randomBytes(32), FLOW_MINUTES);
      store.recordSend("email", reserve("email", email, id));
      return codeStep(id, "email", "sign-in", mask("email", email), null, null);
    }
    store.createFlow(id, user.id(), user.email(), "login", "email-code", "{\"method\":\"email-code\"}", null, null, FLOW_MINUTES);
    return sendCode(id, "email", user.email(), user.id(), "email-code", "sign-in");
  }

  /** Creates a code, stores only its hash on the flow, sends it, and returns the code step. Sending is rate limited. */
  private Map<String, Object> sendCode(String flowId, String channel, String destination, long userId, String stage, String purpose) {
    return sendCode(flowId, channel, destination, userId, stage, purpose, true);
  }

  private Map<String, Object> sendCode(String flowId, String channel, String destination, long userId, String stage, String purpose,
      boolean showDestination) {
    String key = reserve(channel, destination, flowId);
    String code = String.format("%06d", RANDOM.nextInt(1_000_000));
    store.moveFlow(flowId, stage, null, codeHash(flowId, code));
    try {
      if ("sms".equals(channel)) delivery.sendSms(destination, "KnowledgeBridge code: " + code + ". It expires in " + CODE_MINUTES + " minutes.");
      else if ("reset".equals(purpose)) delivery.sendEmail(destination, "Your KnowledgeBridge password reset code",
          "Your KnowledgeBridge password reset code is " + code + ".\n\nIt expires in " + CODE_MINUTES
              + " minutes. If you did not ask to reset your password, ignore this message; your password is unchanged.");
      else delivery.sendEmail(destination, "Your KnowledgeBridge code",
          "Your KnowledgeBridge verification code is " + code + ".\n\nIt expires in " + CODE_MINUTES
              + " minutes. If you did not ask for it, ignore this message; nobody can sign in without it.");
    } catch (CodeDelivery.DeliveryFailed e) {
      store.deleteFlow(flowId);
      throw new UnavailableException("code delivery failed", null);
    }
    store.recordSend(channel, key);
    Map<String, Object> out = codeStep(flowId, channel, purpose, showDestination ? mask(channel, destination) : null, null, null);
    // Development without SMTP/Twilio: the code is in the backend console, not in an inbox or on a phone. Say so on screen.
    if ("sms".equals(channel) ? delivery.smsDevLog() : delivery.emailDevLog()) out.put("devDelivery", true);
    return out;
  }

  /** Applies the send limits (per destination and overall, per hour) and returns the destination key. */
  private String reserve(String channel, String destination, String flowId) {
    String key = hex(sha256((channel + ":" + destination.toLowerCase(java.util.Locale.ROOT)).getBytes(StandardCharsets.UTF_8)));
    if (store.recentSends(key, 60) >= SENDS_PER_DESTINATION_PER_HOUR || store.recentSends(60) >= SENDS_OVERALL_PER_HOUR) {
      store.deleteFlow(flowId);
      throw new UnavailableException("too many codes requested", null);
    }
    return key;
  }

  private Map<String, Object> verifyDelivered(SecurityStore.Flow flow, String value, KbPrincipal sessionUser,
      HttpServletRequest request, HttpServletResponse response) {
    byte[] expected = flow.secret();
    boolean codeMatches = expected != null && value.length() >= 6 && value.length() <= 8
        && MessageDigest.isEqual(expected, codeHash(flow.id(), value));
    if (codeMatches && flow.userId() == null && "login".equals(flow.action()) && domains != null
        && parse(flow.command()).path("provision").asBoolean(false)) {
      // The person proved they own an address at an allowed domain: their account is created now, then they sign in.
      long created = domains.provision(flow.email()).orElseThrow(() -> fail(flow));
      return afterEmailCode(flow, created, request, response);
    }
    if (flow.userId() == null || !codeMatches) throw fail(flow);
    long userId = flow.userId();
    switch (flow.action()) {
      case "reset" -> {
        store.moveFlow(flow.id(), "new-password", null, null);
        return step(flow.id(), "new-password");
      }
      case "phone" -> {
        store.setPhone(userId, text(parse(flow.command()), "value"));
        store.deleteFlow(flow.id());
        audit.record(userId, "security.phone.verified", sessionUser.email(), null);
        return complete("updated");
      }
      case "recovery-email" -> {
        store.setRecoveryEmail(userId, text(parse(flow.command()), "value").trim());
        store.deleteFlow(flow.id());
        audit.record(userId, "security.recovery-email.verified", sessionUser.email(), null);
        return complete("updated");
      }
      default -> {
        if ("recover".equals(flow.action())) return recoveryGranted(flow, userId, "recovery e-mail code", request, response);
        // A sign-in code: after the e-mail step the second factor comes next; an SMS code is that second factor.
        return "email-code".equals(flow.stage()) ? afterEmailCode(flow, userId, request, response) : signIn(flow, userId, request, response);
      }
    }
  }

  private Map<String, Object> afterEmailCode(SecurityStore.Flow flow, long userId, HttpServletRequest request, HttpServletResponse response) {
    KbPrincipal principal = users.findById(userId).filter(KbPrincipal::enabled).orElse(null);
    if (principal == null) throw fail(flow);
    return afterFirstFactor(flow, principal, null, "email-code", request, response);
  }

  /** The code is never stored: only a hash bound to this flow, compared in constant time. */
  private static byte[] codeHash(String flowId, String code) {
    return sha256((flowId + ":" + code).getBytes(StandardCharsets.UTF_8));
  }

  private static byte[] sha256(byte[] data) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(data);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 unavailable");
    }
  }

  private static String hex(byte[] bytes) {
    StringBuilder out = new StringBuilder();
    for (byte b : bytes) out.append(String.format("%02x", b));
    return out.toString();
  }

  /** Shows enough to recognise the destination: first letter and domain of an address, last two digits of a number. */
  static String mask(String channel, String destination) {
    if ("sms".equals(channel)) {
      int keep = Math.min(2, destination.length());
      return "+" + "•".repeat(Math.max(0, destination.length() - 1 - keep)) + destination.substring(destination.length() - keep);
    }
    int at = destination.indexOf('@');
    if (at <= 0) return "•••";
    return destination.charAt(0) + "•••" + destination.substring(at);
  }

  // -------------------------------------------------------------- failures

  /**
   * One wrong proof. A wrong password or passkey counts towards the five-mistake lock; a wrong one-time code (authenticator,
   * SMS, e-mail, backup) counts towards its own ten-mistake lock. The answer names the kind so the screen can say "incorrect
   * code" rather than "incorrect password".
   */
  private Denied fail(SecurityStore.Flow flow) {
    String proof = proofKind(flow);
    boolean code = "code".equals(proof) || "backup-code".equals(proof);
    int onFlow = store.failFlow(flow.id());
    boolean admin = users.isAdminEmail(flow.email());
    int total = code ? attempts.recordCodeFailure(flow.email(), admin) : attempts.recordFailure(flow.email(), admin);
    int limit = code ? LoginAttempts.MAX_CODE_FAILURES : LoginAttempts.MAX_FAILURES;
    if (onFlow >= (code ? MAX_CODE_PROOFS : MAX_PROOFS) || total >= limit) store.deleteFlow(flow.id());
    return outcome(flow.email(), total, limit, proof);
  }

  private static String proofKind(SecurityStore.Flow flow) {
    return switch (flow.stage()) {
      case "passkey", "confirm-passkey", "passkey-2fa", "confirm-passkey-2fa" -> "passkey";
      case "password" -> "password";
      case "backup-code" -> "backup-code";
      default -> "code";
    };
  }

  private Denied failedLogin(String email) {
    return outcome(email, attempts.recordFailure(email, users.isAdminEmail(email)), LoginAttempts.MAX_FAILURES, "password");
  }

  private Denied outcome(String email, int total, int limit, String proof) {
    if (total >= limit) {
      audit.record(null, "login.locked", email, total + " failed attempts");
      return locked();
    }
    return new Denied(401, Map.of("code", "unauthenticated", "attemptsLeft", limit - total, "proof", proof));
  }

  private static Denied locked() {
    return new Denied(401, Map.of("code", "locked"));
  }

  // ------------------------------------------------------------ responses

  private Map<String, Object> flowBase(String id, String step) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("step", step);
    out.put("flowId", id);
    out.put("expiresAt", store.flowExpiry(id).toInstant().toString());
    return out;
  }

  private Map<String, Object> step(String id, String step) {
    return flowBase(id, step);
  }

  private Map<String, Object> codeStep(String id, String purpose, String qrImage, String setupKey) {
    return codeStep(id, "totp", purpose, null, qrImage, setupKey);
  }

  private Map<String, Object> codeStep(String id, String method, String purpose, String destination, String qrImage, String setupKey) {
    Map<String, Object> out = flowBase(id, "code");
    out.put("method", method);
    if (destination != null) out.put("destination", destination);
    out.put("purpose", purpose);
    if (qrImage != null) out.put("qrImage", qrImage);
    if (setupKey != null) out.put("setupKey", setupKey);
    return out;
  }

  private Map<String, Object> passkeyStep(String id, byte[] challenge, List<SecurityStore.Key> keys) {
    Map<String, Object> options = new LinkedHashMap<>();
    options.put("challenge", B64.encodeToString(challenge));
    options.put("rpId", passkeys.rpId());
    options.put("timeout", 120000);
    options.put("allowCredentials", descriptors(keys));
    options.put("userVerification", passkeys.userVerification());
    Map<String, Object> out = flowBase(id, "passkey");
    out.put("options", options);
    return out;
  }

  private Map<String, Object> creationStep(String id, byte[] challenge, KbPrincipal user, String storage) {
    SecurityStore.Profile profile = store.profile(user.id());
    Map<String, Object> selection = new LinkedHashMap<>();
    selection.put("residentKey", "required");
    selection.put("requireResidentKey", true);
    selection.put("userVerification", passkeys.userVerification());
    if ("hardware".equals(storage)) selection.put("authenticatorAttachment", "cross-platform");
    List<Map<String, Object>> algorithms = new ArrayList<>();
    for (long alg : Passkeys.ALGORITHMS) algorithms.add(Map.of("type", "public-key", "alg", alg));
    Map<String, Object> options = new LinkedHashMap<>();
    options.put("challenge", B64.encodeToString(challenge));
    options.put("rp", Map.of("id", passkeys.rpId(), "name", passkeys.rpName()));
    options.put("user", Map.of("id", B64.encodeToString(profile.handle()), "name", user.email(),
        "displayName", user.name().isBlank() ? user.email() : user.name().substring(0, Math.min(120, user.name().length()))));
    options.put("pubKeyCredParams", algorithms);
    options.put("timeout", 120000);
    options.put("excludeCredentials", descriptors(store.keys(user.id())));
    options.put("authenticatorSelection", selection);
    options.put("attestation", "none");
    Map<String, Object> out = flowBase(id, "register-passkey");
    out.put("options", options);
    return out;
  }

  private static List<Map<String, Object>> descriptors(List<SecurityStore.Key> keys) {
    List<Map<String, Object>> out = new ArrayList<>();
    for (SecurityStore.Key key : keys) out.add(Map.of("id", B64.encodeToString(key.credentialId()), "type", "public-key"));
    return out;
  }

  private static Map<String, Object> complete(String result) {
    Map<String, Object> out = new HashMap<>();
    out.put("step", "complete");
    out.put("result", result);
    return out;
  }

  // -------------------------------------------------------------- helpers

  private static KbPrincipal currentUser() {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth == null || !(auth.getPrincipal() instanceof KbPrincipal principal)) {
      throw new Denied(401, Map.of("code", "unauthenticated"));
    }
    return principal;
  }

  private byte[] encrypt(String plaintext, long userId) {
    try {
      return cipher.encrypt(plaintext, "totp-" + userId);
    } catch (SecretCipher.SecretException e) {
      throw new UnavailableException("secret storage is not configured", null);
    }
  }

  private String decrypt(byte[] stored, long userId) {
    try {
      return cipher.decrypt(stored, "totp-" + userId);
    } catch (SecretCipher.SecretException e) {
      throw new UnavailableException("secret storage unavailable", null);
    }
  }

  private static String text(JsonNode node, String field) {
    JsonNode value = node.path(field);
    return value.isTextual() ? value.asText() : "";
  }

  private static long number(JsonNode node, String field) {
    try {
      return Long.parseLong(text(node, field));
    } catch (NumberFormatException e) {
      throw new IllegalArgumentException(field);
    }
  }

  private static byte[] decode(JsonNode node, String field) {
    String value = text(node, field);
    if (value.isEmpty()) throw new IllegalArgumentException(field);
    return Base64.getUrlDecoder().decode(value);
  }

  private static JsonNode parse(String json) {
    try {
      return new tools.jackson.databind.ObjectMapper().readTree(json);
    } catch (tools.jackson.core.JacksonException e) {
      throw new IllegalStateException("stored flow is unreadable");
    }
  }

  private static byte[] randomBytes(int length) {
    byte[] bytes = new byte[length];
    RANDOM.nextBytes(bytes);
    return bytes;
  }

  private static String newId() {
    return B64.encodeToString(randomBytes(32));
  }
}
