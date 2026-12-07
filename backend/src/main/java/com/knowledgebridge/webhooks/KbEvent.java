package com.knowledgebridge.webhooks;

import java.time.Instant;
import java.util.Map;
import java.util.Set;

/**
 * Something that happened that outside systems may subscribe to. {@code data} holds identifiers and short codes only: never
 * document text, question text, keys or personal details beyond a document title.
 */
public record KbEvent(String type, Map<String, Object> data, Instant at) {
  /** A document finished indexing: {@code id}, {@code group}, {@code title}. */
  public static final String DOCUMENT_INDEXED = "document.indexed";
  /** A document could not be indexed: {@code id}, {@code group}, {@code code}. */
  public static final String DOCUMENT_FAILED = "document.failed";
  /** A question found no supported answer: {@code reason}, {@code model}. */
  public static final String ANSWER_GAP = "answer.gap";
  /** Sent only by the Test button. */
  public static final String TEST = "webhook.test";
  /** The events a webhook may subscribe to. */
  public static final Set<String> SUBSCRIBABLE = Set.of(DOCUMENT_INDEXED, DOCUMENT_FAILED, ANSWER_GAP);

  /** An event that happened now. */
  public static KbEvent now(String type, Map<String, Object> data) {
    return new KbEvent(type, data, Instant.now());
  }
}
