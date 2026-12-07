package com.knowledgebridge.ingest;

/** A file that cannot become Markdown. The code is stable and is stored as documents.error_code. */
public class ParseException extends RuntimeException {
  private final String code;

  public ParseException(String code) {
    super(code, null, false, false);
    this.code = code;
  }

  public ParseException(String code, Throwable cause) {
    super(code, cause, false, false);
    this.code = code;
  }

  public String code() {
    return code;
  }
}
