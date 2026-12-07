package com.knowledgebridge.knowledge;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Devices in a personal data export are named by browser and system instead of the raw user agent. */
class PersonalDataDeviceTest {
  @Test
  void namesTheBrowserAndSystem() {
    assertThat(PersonalData.device("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"))
        .isEqualTo("Chrome on Windows");
    assertThat(PersonalData.device("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0"))
        .isEqualTo("Edge on Windows");
    assertThat(PersonalData.device("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1"))
        .isEqualTo("Safari on iOS");
    assertThat(PersonalData.device("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).isEqualTo("Firefox on Linux");
    assertThat(PersonalData.device("")).isEqualTo("Unknown browser on unknown system");
  }
}
