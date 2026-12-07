package com.knowledgebridge.ai;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

class TokenMeterTest {
  @AfterEach
  void clean() {
    TokenMeter.end();
  }

  @Test
  void addsEveryCallMadeForOneRequest() {
    TokenMeter.begin();
    TokenMeter.add(new LlmClient.Completion("a", 100, 20));
    TokenMeter.add(new LlmClient.Completion("b", 30, 5, null, 0, 50));
    var tally = TokenMeter.end();
    assertThat(tally.input()).isEqualTo(130);
    assertThat(tally.output()).isEqualTo(25);
    assertThat(tally.total()).isEqualTo(120 + 50);
    assertThat(tally.calls()).isEqualTo(2);
    assertThat(tally.reported()).isTrue();
  }

  @Test
  void aCallWithoutUsageIsCountedButNeverGivenANumber() {
    TokenMeter.begin();
    TokenMeter.add(new LlmClient.Completion("a", 0, 0));
    var tally = TokenMeter.end();
    assertThat(tally.calls()).isEqualTo(1);
    assertThat(tally.total()).isZero();
    assertThat(tally.reported()).isFalse();
  }

  @Test
  void aRequestThatCalledNoModelHasAnEmptyTally() {
    TokenMeter.begin();
    var tally = TokenMeter.end();
    assertThat(tally.calls()).isZero();
    assertThat(tally.reported()).isFalse();
  }

  @Test
  void tallyStartsFreshForEachRequestAndNothingLeaksBetweenThem() {
    TokenMeter.begin();
    TokenMeter.add(new LlmClient.Completion("a", 10, 1));
    TokenMeter.end();
    TokenMeter.begin();
    assertThat(TokenMeter.peek().total()).isZero();
  }

  @Test
  void callsOutsideARequestAreIgnored() {
    TokenMeter.add(new LlmClient.Completion("a", 10, 1));
    assertThat(TokenMeter.peek().calls()).isZero();
  }
}
