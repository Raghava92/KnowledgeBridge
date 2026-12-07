package com.knowledgebridge;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/** A clock tests can move, so one-time-code expiry can be checked without waiting thirty real seconds. */
public class MutableClock extends Clock {
  private volatile Instant now = Instant.parse("2026-10-21T12:00:05Z");

  public void set(Instant value) {
    now = value;
  }

  public void advance(Duration by) {
    now = now.plus(by);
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

  @TestConfiguration
  public static class Config {
    @Bean
    @Primary
    public MutableClock mutableClock() {
      return new MutableClock();
    }
  }
}
