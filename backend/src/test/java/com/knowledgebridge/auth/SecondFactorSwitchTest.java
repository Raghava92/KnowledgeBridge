package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import org.junit.jupiter.api.Test;

class SecondFactorSwitchTest {
  private static SecurityStore.Profile enrolled() {
    return new SecurityStore.Profile(1, 1, true, "totp", true, 0, new byte[] {1}, new byte[32], false, null, null, true, true, true, true);
  }

  @Test
  void whenSwitchedOffNothingAsksForAnAuthenticatorAndNobodyIsSentToSetup() {
    SecurityStore store = mock(SecurityStore.class);
    when(store.profile(1)).thenReturn(enrolled());
    SecondFactorPolicy off = new SecondFactorPolicy(false, true, false, 0, store, mock(CodeDelivery.class), Clock.systemUTC());
    assertThat(off.enabled()).isFalse();
    assertThat(off.wanted(enrolled(), "password")).isFalse();
    assertThat(off.anyWanted(enrolled())).isFalse();
    assertThat(off.needsEnrollment(1)).isFalse();
  }

  @Test
  void whenSwitchedOnTheEnrolmentsAreKeptAndAsked() {
    SecurityStore store = mock(SecurityStore.class);
    when(store.profile(1)).thenReturn(enrolled());
    SecondFactorPolicy on = new SecondFactorPolicy(true, true, false, 0, store, mock(CodeDelivery.class), Clock.systemUTC());
    assertThat(on.wanted(enrolled(), "passkey")).isTrue();
    assertThat(on.anyWanted(enrolled())).isTrue();
  }
}
