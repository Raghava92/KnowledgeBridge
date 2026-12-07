package com.knowledgebridge.auth;

import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The workspace's second-factor rule. Every sign-in (password, e-mail code or passkey) is followed by a second factor:
 * an authenticator app code or an SMS code to the person's verified number. A person who has neither yet may sign in
 * only to set one up (see {@link SecuritySetupFilter}). The rule is configuration, not a screen switch, so an
 * administrator cannot weaken it by accident: {@code kb.security.require-second-factor} (default true).
 */
@Component
public class SecondFactorPolicy {
  private final boolean enabled;
  private final boolean required;
  private final boolean locked;
  private final int totpGraceSeconds;
  private final SecurityStore store;
  private final CodeDelivery delivery;
  private final java.time.Clock clock;

  public SecondFactorPolicy(@Value("${kb.security.second-factor-enabled:true}") boolean enabled,
      @Value("${kb.security.require-second-factor:true}") boolean required,
      @Value("${kb.security.lock-second-factor:false}") boolean locked,
      @Value("${kb.security.totp-grace-seconds:0}") int totpGraceSeconds, SecurityStore store, CodeDelivery delivery,
      java.time.Clock clock) {
    this.clock = clock;
    this.enabled = enabled;
    this.required = required;
    this.locked = locked;
    this.totpGraceSeconds = Math.max(0, Math.min(totpGraceSeconds, 10));
    this.store = store;
    this.delivery = delivery;
  }

  /**
   * Whether a person without a second factor is held on the security screen until they set one up. Off by default: they
   * use the app and are reminded every hour instead (kb.security.hold-until-enrolled).
   */
  private boolean holdUntilEnrolled;

  @org.springframework.beans.factory.annotation.Autowired
  void setHoldUntilEnrolled(@Value("${kb.security.hold-until-enrolled:false}") boolean hold) {
    this.holdUntilEnrolled = hold;
  }

  /** Seconds since the epoch, from the shared clock. */
  public long nowSeconds() {
    return clock.instant().getEpochSecond();
  }

  public int totpGraceSeconds() {
    return totpGraceSeconds;
  }

  /** True when the workspace forbids switching the second factor off for any sign-in method. */
  public boolean locked() {
    return locked;
  }

  /** Whether the second factor follows this first factor: always when locked, otherwise as the person chose. */
  public boolean wanted(SecurityStore.Profile profile, String first) {
    if (!enabled) return false;
    if (locked) return true;
    return switch (first) {
      case "password" -> profile.secondFactorPassword();
      case "passkey" -> profile.secondFactorPasskey();
      case "email-code" -> profile.secondFactorEmail();
      default -> true;
    };
  }

  public boolean anyWanted(SecurityStore.Profile profile) {
    return enabled && (locked || profile.secondFactorPassword() || profile.secondFactorPasskey() || profile.secondFactorEmail());
  }

  /**
   * True for a person who must set up a second factor before using the app: holding is switched on, some sign-in method
   * wants a second factor and none exists.
   */
  public boolean needsEnrollment(long userId) {
    if (!enabled || !required || !holdUntilEnrolled) return false;
    SecurityStore.Profile profile = store.profile(userId);
    return anyWanted(profile) && methods(profile).isEmpty();
  }

  /** False while second factors are switched off for the whole server (kb.security.second-factor-enabled). */
  public boolean enabled() {
    return enabled;
  }

  public boolean required() {
    return required;
  }

  /**
   * The second factors this person can use right now, best first: "totp" (authenticator), "passkey", then "sms" (only when SMS
   * delivery works). A text-message preference moves "sms" to the front. Any one of them is enough, so losing one leaves the others.
   */
  public List<String> methods(SecurityStore.Profile profile) {
    List<String> methods = new ArrayList<>();
    if (profile.totpEnabled()) methods.add("totp");
    if (!store.keys(profile.userId()).isEmpty()) methods.add("passkey");
    if (profile.phone() != null && delivery.smsAvailable()) methods.add("sms");
    if ("sms".equals(profile.mfa()) && methods.remove("sms")) methods.add(0, "sms");
    return methods;
  }

  public boolean hasSecondFactor(long userId) {
    return !methods(store.profile(userId)).isEmpty();
  }
}
