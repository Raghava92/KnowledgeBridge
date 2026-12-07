package com.knowledgebridge.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.knowledgebridge.ai.LlmClient.Completion;
import com.knowledgebridge.ai.LlmClient.ProviderException;
import com.knowledgebridge.ai.LlmClient.Target;
import java.util.Map;
import org.junit.jupiter.api.Test;

class LlmRouterRetryTest {
  private static final Target TARGET = new Target("m", "api", "openai-compatible", "https://example.test/v1", "x", "key", 100, 10);
  private static final Completion OK = new Completion("{}", 1, 1);

  private final OpenAiCompatibleClient client = mock(OpenAiCompatibleClient.class);
  private final LlmRouter router = new LlmRouter(client, mock(AnthropicClient.class), new long[] {1, 1});

  @Test
  void aRateLimitOrServerErrorIsRetriedAndThenSucceeds() {
    when(client.complete(any(), any(), any(), any())).thenThrow(new ProviderException("provider HTTP 429", null))
        .thenThrow(new ProviderException("provider HTTP 503", null)).thenReturn(OK);
    assertThat(router.complete(TARGET, "s", "u", Map.of())).isSameAs(OK);
    verify(client, times(3)).complete(any(), any(), any(), any());
  }

  @Test
  void aRejectedKeyIsNotRetried() {
    when(client.complete(any(), any(), any(), any())).thenThrow(new ProviderException("provider HTTP 401", null));
    assertThatThrownBy(() -> router.complete(TARGET, "s", "u", Map.of())).isInstanceOf(ProviderException.class);
    verify(client, times(1)).complete(any(), any(), any(), any());
  }

  @Test
  void aFailureThatKeepsHappeningIsReportedAfterTwoRetries() {
    when(client.complete(any(), any(), any(), any())).thenThrow(new ProviderException("provider unreachable", null));
    assertThatThrownBy(() -> router.complete(TARGET, "s", "u", Map.of())).hasMessageContaining("unreachable");
    verify(client, times(3)).complete(any(), any(), any(), any());
  }

  @Test
  void everyCompletedCallIsCountedOnceEvenWhenAnEarlierAttemptFailed() {
    when(client.complete(any(), any(), any(), any())).thenThrow(new ProviderException("provider HTTP 429", null))
        .thenReturn(new Completion("{}", 40, 10)).thenReturn(new Completion("{}", 60, 5));
    TokenMeter.begin();
    try {
      router.complete(TARGET, "s", "u", Map.of());
      router.complete(TARGET, "s", "u", Map.of());
      var tally = TokenMeter.peek();
      assertThat(tally.calls()).isEqualTo(2); // the failed attempt reported nothing and is not a call with tokens
      assertThat(tally.input()).isEqualTo(100);
      assertThat(tally.output()).isEqualTo(15);
      assertThat(tally.total()).isEqualTo(115);
    } finally {
      TokenMeter.end();
    }
  }
}
