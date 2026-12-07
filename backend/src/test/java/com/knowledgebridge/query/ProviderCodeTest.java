package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ProviderCodeTest {
  @Test
  void aRejectedRequestIsNamedAsSuchNotAsAnOutage() {
    assertThat(AnswerService.providerCode("provider HTTP 400")).isEqualTo("provider-request-rejected");
    assertThat(AnswerService.providerCode("provider HTTP 401")).isEqualTo("provider-authentication-failed");
    assertThat(AnswerService.providerCode("provider HTTP 402")).isEqualTo("provider-credits-exhausted");
    assertThat(AnswerService.providerCode("provider HTTP 429")).isEqualTo("provider-rate-limited");
    assertThat(AnswerService.providerCode("provider unreachable")).isEqualTo("provider-unavailable");
    assertThat(AnswerService.providerCode(null)).isEqualTo("provider-unavailable");
  }
}
