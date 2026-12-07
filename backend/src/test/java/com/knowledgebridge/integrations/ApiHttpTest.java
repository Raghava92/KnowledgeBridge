package com.knowledgebridge.integrations;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class ApiHttpTest {
  @Test
  void retryAfterReadsDelaySecondsAndHttpDatesAndIgnoresNonsense() {
    assertThat(ApiHttp.retryAfter("120")).isEqualTo(120);
    assertThat(ApiHttp.retryAfter(" 0 ")).isZero();
    assertThat(ApiHttp.retryAfter("999999")).isEqualTo(86_400);
    String inAMinute = ZonedDateTime.now(ZoneOffset.UTC).plusSeconds(60).format(DateTimeFormatter.RFC_1123_DATE_TIME);
    assertThat(ApiHttp.retryAfter(inAMinute)).isBetween(55L, 60L);
    String past = ZonedDateTime.now(ZoneOffset.UTC).minusHours(1).format(DateTimeFormatter.RFC_1123_DATE_TIME);
    assertThat(ApiHttp.retryAfter(past)).isZero();
    assertThat(ApiHttp.retryAfter(null)).isZero();
    assertThat(ApiHttp.retryAfter("soon")).isZero();
  }

  @Test
  void aSyncLimitedToItsProvidersHostsCannotCallAnyOtherHost() {
    ApiHttp.restrictTo(Set.of("api.github.com", "*.sharepoint.com"));
    try {
      assertThatThrownBy(() -> ApiHttp.getBytes("https://evil.example.org/steal", Map.of()))
          .isInstanceOfSatisfying(ProviderError.class, e -> assertThat(e.code()).isEqualTo("host-not-allowed"));
      assertThatThrownBy(() -> ApiHttp.getBytes("https://sharepoint.com.evil.org/x", Map.of()))
          .isInstanceOfSatisfying(ProviderError.class, e -> assertThat(e.code()).isEqualTo("host-not-allowed"));
      ApiHttp.checkHost(java.net.URI.create("https://API.github.com/repos"));
      ApiHttp.checkHost(java.net.URI.create("https://contoso.sharepoint.com/file"));
    } finally {
      ApiHttp.unrestrict();
    }
    ApiHttp.checkHost(java.net.URI.create("https://anything.example.org/"));
  }
}
