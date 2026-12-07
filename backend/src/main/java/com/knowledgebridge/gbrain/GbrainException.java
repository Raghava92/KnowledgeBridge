package com.knowledgebridge.gbrain;

public class GbrainException extends RuntimeException {
  private final String code;
  private final boolean unavailable;

  public GbrainException(String code, boolean unavailable, Throwable cause) {
    super(code, cause);
    this.code = code;
    this.unavailable = unavailable;
  }

  public GbrainException(String code, boolean unavailable) {
    this(code, unavailable, null);
  }

  /** GBrain's own error code, or a client-side code such as "unreachable". */
  public String code() {
    return code;
  }

  /** True when GBrain could not be reached or authenticated, as opposed to rejecting a request. */
  public boolean unavailable() {
    return unavailable;
  }
}
