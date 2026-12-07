package com.knowledgebridge.models;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * A circuit breaker per model. A model that fails {@link #TRIP_AFTER} calls in a row (after the router's own short retries)
 * is skipped for {@link #COOL_DOWN}, so new questions go straight to the next model instead of waiting on a provider that is
 * down. After the cool-down one call is let through again; a success closes the circuit, a failure opens it for another
 * cool-down. State is kept in memory per server: a restart, or a second server, starts with every model available.
 */
@Component
public class ModelHealth {
  static final int TRIP_AFTER = 3;
  static final Duration COOL_DOWN = Duration.ofMinutes(5);

  /** What an administrator sees for one model; {@code skippedUntil} is null while the model is in use. */
  public record View(int consecutiveFailures, String lastError, Instant lastFailureAt, Instant lastSuccessAt,
      Instant skippedUntil) {}

  private record State(int failures, String lastError, Instant lastFailureAt, Instant lastSuccessAt, Instant openUntil) {
    static final State NEW = new State(0, null, null, null, null);
  }

  private final Map<UUID, State> states = new ConcurrentHashMap<>();
  private final Clock clock;

  @Autowired
  public ModelHealth() {
    this(Clock.systemUTC());
  }

  ModelHealth(Clock clock) {
    this.clock = clock;
  }

  /** False while the model's circuit is open (it failed repeatedly and its cool-down has not passed). */
  public boolean available(UUID model) {
    State state = states.get(model);
    return state == null || state.openUntil() == null || !clock.instant().isBefore(state.openUntil());
  }

  /** Records a successful call: the failure count resets and the circuit closes. */
  public void succeeded(UUID model) {
    states.compute(model, (id, old) -> new State(0, (old == null ? State.NEW : old).lastError(),
        (old == null ? State.NEW : old).lastFailureAt(), clock.instant(), null));
  }

  /** Records a failed call; {@code reason} is a short provider code, never request text or a key. */
  public void failed(UUID model, String reason) {
    Instant now = clock.instant();
    states.compute(model, (id, old) -> {
      State before = old == null ? State.NEW : old;
      int failures = before.failures() + 1;
      Instant open = failures >= TRIP_AFTER ? now.plus(COOL_DOWN) : null;
      return new State(failures, reason, now, before.lastSuccessAt(), open);
    });
  }

  /** The model's current health for the AI models page; a model never called shows zero failures. */
  public View view(UUID model) {
    State state = states.getOrDefault(model, State.NEW);
    Instant skipped = available(model) ? null : state.openUntil();
    return new View(state.failures(), state.lastError(), state.lastFailureAt(), state.lastSuccessAt(), skipped);
  }
}
