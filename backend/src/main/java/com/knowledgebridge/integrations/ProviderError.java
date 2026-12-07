package com.knowledgebridge.integrations;

/**
 * A provider failure reduced to a stable code: unauthorized, rate-limited, not-found, rejected or unavailable. A
 * rate-limited failure may carry how long the provider asked us to wait (its Retry-After), in seconds.
 */
public class ProviderError extends RuntimeException {
  private final String code;
  private final long retryAfterSeconds;

  public ProviderError(String code) {
    this(code, 0);
  }

  /** A failure with the provider's requested wait in seconds (0 when it named none). */
  public ProviderError(String code, long retryAfterSeconds) {
    super(code, null, false, false);
    this.code = code;
    this.retryAfterSeconds = Math.max(0, retryAfterSeconds);
  }

  public String code() {
    return code;
  }

  /** Seconds the provider asked us to wait before the next call; 0 when it named none. */
  public long retryAfterSeconds() {
    return retryAfterSeconds;
  }
}
