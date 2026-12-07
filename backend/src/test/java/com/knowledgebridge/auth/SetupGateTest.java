package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

/** Replacing the administrator from the sign-in page is offered only when switched on and guarded by the setup token. */
class SetupGateTest {
  private static SetupGate gate(String profile, String token, boolean recovery) {
    MockEnvironment env = new MockEnvironment();
    env.setActiveProfiles(profile);
    return new SetupGate(env, false, token, recovery);
  }

  @Test
  void recoveryNeedsTheSwitchAndAToken() {
    assertThat(gate("prod", "a-long-setup-token", true).recoveryOffered()).isTrue();
    assertThat(gate("prod", "a-long-setup-token", false).recoveryOffered()).isFalse();
    assertThat(gate("prod", "", true).recoveryOffered()).isFalse();
    assertThat(gate("prod", "   ", true).recoveryOffered()).isFalse();
  }

  @Test
  void onlyTheExactTokenMatches() {
    SetupGate gate = gate("prod", "a-long-setup-token", true);
    assertThat(gate.tokenMatches("a-long-setup-token")).isTrue();
    assertThat(gate.tokenMatches(" a-long-setup-token ")).isTrue();
    assertThat(gate.tokenMatches("a-long-setup-tokeN")).isFalse();
    assertThat(gate.tokenMatches("")).isFalse();
    assertThat(gate.tokenMatches(null)).isFalse();
    assertThat(gate("prod", "", true).tokenMatches("")).isFalse();
  }

  @Test
  void demoSignInStaysOutOfProduction() {
    MockEnvironment env = new MockEnvironment();
    env.setActiveProfiles("dev", "prod");
    assertThat(new SetupGate(env, true, "", false).demo()).isFalse();
    MockEnvironment dev = new MockEnvironment();
    dev.setActiveProfiles("dev");
    assertThat(new SetupGate(dev, true, "", false).demo()).isTrue();
  }
}
