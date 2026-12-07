package com.knowledgebridge.ingest;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

public class JsonParser implements DocumentParser {
  private static final ObjectMapper MAPPER = new ObjectMapper();

  @Override
  public String parse(byte[] data) {
    String text = PlainTextParser.decode(data);
    if (text.isBlank()) throw new ParseException("empty_file");
    try {
      String pretty = MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(MAPPER.readTree(text));
      return "```json\n" + pretty + "\n```";
    } catch (JacksonException e) {
      throw new ParseException("corrupt_file", e);
    }
  }
}
