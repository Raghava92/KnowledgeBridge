package com.knowledgebridge.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/**
 * What the sign-in page may offer before anyone is signed in, read once from the server settings: the profile, the demo
 * sign-in switch, the operator's {@code KB_SETUP_TOKEN} and the administrator-recovery switch ({@code KB_SETUP_RECOVERY}).
 */
@Component
class SetupGate {
  private final boolean production;
  private final boolean demo;
  private final boolean recovery;
  private final String setupToken;

  SetupGate(Environment env, @Value("${kb.demo-login:false}") boolean demoLogin, @Value("${KB_SETUP_TOKEN:}") String setupToken,
      @Value("${kb.setup.admin-recovery:false}") boolean recovery) {
    this.production = env.acceptsProfiles(Profiles.of("prod"));
    this.demo = demoLogin && env.acceptsProfiles(Profiles.of("dev")) && !production;
    this.setupToken = setupToken == null ? "" : setupToken.strip();
    this.recovery = recovery;
  }

  /** True with the prod profile. */
  boolean production() {
    return production;
  }

  /** True when one-click demo sign-in is allowed (dev profile only). */
  boolean demo() {
    return demo;
  }

  /** True when the operator set a setup token. */
  boolean hasToken() {
    return !setupToken.isEmpty();
  }

  /**
   * True when the sign-in page may replace the administrators: the operator switched it on and set a setup token, which
   * every replacement must carry. Off unless switched on, so a company deployment does not offer it.
   */
  boolean recoveryOffered() {
    return recovery && hasToken();
  }

  /** Compares with the setup token in constant time, so it cannot be guessed one character at a time. */
  boolean tokenMatches(String given) {
    if (given == null || setupToken.isEmpty()) return false;
    return MessageDigest.isEqual(setupToken.getBytes(StandardCharsets.UTF_8), given.strip().getBytes(StandardCharsets.UTF_8));
  }
}
