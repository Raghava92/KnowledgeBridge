package com.knowledgebridge.query;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * What happened to recent questions, kept in memory for System health: how many were answered, reused from the cache,
 * ended as a knowledge gap (and why) or failed at the provider. It holds no question text, no answers and no keys, only
 * the kind of event, a short reason and the model name, and it starts empty after every restart.
 */
@org.springframework.stereotype.Component
public class AnswerDiagnostics {
  private static final int KEEP = 40;

  public record Event(Instant at, String kind, String reason, String model) {}

  public record Snapshot(long answered, long reusedExact, long reusedSimilar, long gaps, long providerFailures, long providerRetries,
      Map<String, Long> gapReasons, List<Event> recent) {}

  private final AtomicLong answered = new AtomicLong();
  private final AtomicLong reusedExact = new AtomicLong();
  private final AtomicLong reusedSimilar = new AtomicLong();
  private final AtomicLong gaps = new AtomicLong();
  private final AtomicLong failures = new AtomicLong();
  private final AtomicLong retries = new AtomicLong();
  private final Map<String, Long> gapReasons = new TreeMap<>();
  private final Deque<Event> recent = new ArrayDeque<>();

  public void answered(String model) {
    answered.incrementAndGet();
  }

  public void reused(boolean similar) {
    (similar ? reusedSimilar : reusedExact).incrementAndGet();
  }

  private org.springframework.context.ApplicationEventPublisher events;

  /** Where unanswered questions are announced (outgoing webhooks); the event carries the reason and model, never the question. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setEvents(org.springframework.context.ApplicationEventPublisher events) {
    this.events = events;
  }

  /** {@code reason} is one of no_evidence, model_declined, quote_mismatch, unreadable_reply; {@code rescued} when a retry fixed it. */
  public void gap(String reason, String model, boolean rescued) {
    synchronized (this) {
      if (rescued) {
        add(new Event(Instant.now(), "rescued", reason, model));
        return;
      }
      gaps.incrementAndGet();
      gapReasons.merge(reason, 1L, Long::sum);
      add(new Event(Instant.now(), "gap", reason, model));
    }
    if (events != null) {
      events.publishEvent(com.knowledgebridge.webhooks.KbEvent.now(com.knowledgebridge.webhooks.KbEvent.ANSWER_GAP,
          java.util.Map.of("reason", reason == null ? "unknown" : reason, "model", model == null ? "" : model)));
    }
  }

  /** A notable step that is neither a gap nor a failure, e.g. an answer built from matching text without the model. */
  public synchronized void event(String kind, String detail, String model) {
    add(new Event(Instant.now(), kind, detail, model));
  }

  public void providerFailure(String detail, String model) {
    failures.incrementAndGet();
    synchronized (this) {
      add(new Event(Instant.now(), "provider_failure", detail, model));
    }
  }

  public synchronized void providerRetry(String detail) {
    retries.incrementAndGet();
    add(new Event(Instant.now(), "provider_retry", detail, null));
  }

  private void add(Event event) {
    recent.addFirst(event);
    while (recent.size() > KEEP) recent.removeLast();
  }

  public synchronized Snapshot snapshot() {
    return new Snapshot(answered.get(), reusedExact.get(), reusedSimilar.get(), gaps.get(), failures.get(), retries.get(),
        new TreeMap<>(gapReasons), new ArrayList<>(recent));
  }
}
