package com.knowledgebridge.sdk;

/**
 * A refused or failed call: {@code status} is the HTTP status (0 when the server could not be reached), {@code code} the
 * API's error code (such as unauthorized, not-found or rate-limited) and {@code retryAfter} the seconds to wait after a
 * 429, or null.
 */
public final class KnowledgeBridgeException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final int status;
  private final String code;
  private final Integer retryAfter;

  /** Builds the exception; the message names the status and code only, never request data. */
  public KnowledgeBridgeException(int status, String code, Integer retryAfter) {
    super("KnowledgeBridge API error " + status + ": " + code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }

  /** The HTTP status, or 0 when the server could not be reached. */
  public int status() {
    return status;
  }

  /** The API's error code. */
  public String code() {
    return code;
  }

  /** Seconds to wait after a 429, or null. */
  public Integer retryAfter() {
    return retryAfter;
  }
}
