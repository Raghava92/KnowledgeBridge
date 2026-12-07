package com.knowledgebridge.ingest;

public interface DocumentParser {
  /** Returns structure-preserving Markdown or throws {@link ParseException} with a stable code. */
  String parse(byte[] data);
}
