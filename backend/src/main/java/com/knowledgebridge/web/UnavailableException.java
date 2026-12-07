package com.knowledgebridge.web;

/** An upstream dependency (GBrain, OpenRouter) is down: surfaces as HTTP 503 code "unavailable" (or a more specific provider code). */
public class UnavailableException extends RuntimeException {
  private final String code;

  public UnavailableException(String message, Throwable cause) {
    this(message, cause, "unavailable");
  }

  public UnavailableException(String message, Throwable cause, String code) {
    super(message, cause);
    this.code = code;
  }

  public String code() {
    return code;
  }
}
