package com.knowledgebridge.models;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ModelHealthTest {
  /** A clock the test moves by hand. */
  private static final class Hand extends Clock {
    private Instant now = Instant.parse("2026-12-04T10:00:00Z");

    void pass(Duration duration) {
      now = now.plus(duration);
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  private final Hand clock = new Hand();
  private final ModelHealth health = new ModelHealth(clock);
  private final UUID model = UUID.randomUUID();

  @Test
  void aModelNeverCalledIsAvailable() {
    assertThat(health.available(model)).isTrue();
    assertThat(health.view(model).consecutiveFailures()).isZero();
    assertThat(health.view(model).skippedUntil()).isNull();
  }

  @Test
  void fewerFailuresThanTheLimitKeepTheModelInUse() {
    for (int i = 1; i < ModelHealth.TRIP_AFTER; i++) health.failed(model, "provider-unavailable");

    assertThat(health.available(model)).isTrue();
    assertThat(health.view(model).lastError()).isEqualTo("provider-unavailable");
  }

  @Test
  void repeatedFailuresSkipTheModelUntilTheCoolDownEnds() {
    for (int i = 0; i < ModelHealth.TRIP_AFTER; i++) health.failed(model, "provider-rate-limited");

    assertThat(health.available(model)).isFalse();
    assertThat(health.view(model).skippedUntil()).isEqualTo(clock.instant().plus(ModelHealth.COOL_DOWN));

    clock.pass(ModelHealth.COOL_DOWN);
    assertThat(health.available(model)).isTrue();
  }

  @Test
  void aSuccessClosesTheCircuitAndResetsTheCount() {
    for (int i = 0; i < ModelHealth.TRIP_AFTER; i++) health.failed(model, "provider-unavailable");
    clock.pass(ModelHealth.COOL_DOWN);

    health.succeeded(model);

    assertThat(health.available(model)).isTrue();
    assertThat(health.view(model).consecutiveFailures()).isZero();
    assertThat(health.view(model).lastSuccessAt()).isEqualTo(clock.instant());
    assertThat(health.view(model).lastError()).isEqualTo("provider-unavailable");
  }

  @Test
  void oneFailureAfterTheCoolDownOpensTheCircuitAgain() {
    for (int i = 0; i < ModelHealth.TRIP_AFTER; i++) health.failed(model, "provider-unavailable");
    clock.pass(ModelHealth.COOL_DOWN);

    health.failed(model, "provider-unavailable");

    assertThat(health.available(model)).isFalse();
  }
}
