package com.knowledgebridge.ingest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class TextParserTest {
  private static byte[] utf8(String s) {
    return s.getBytes(StandardCharsets.UTF_8);
  }

  private static String code(Runnable r) {
    try {
      r.run();
    } catch (ParseException e) {
      return e.code();
    }
    return "none";
  }

  @Test
  void plainTextKeepsContentAndStripsBom() throws Exception {
    String out = new PlainTextParser().parse(utf8("﻿Line one\n\nLine two"));
    assertThat(out).isEqualTo("Line one\n\nLine two");
  }

  @Test
  void plainTextReadsOtherEncodingsButRefusesBinaryData() {
    byte[] binary = new byte[400];
    for (int i = 0; i < binary.length; i++) binary[i] = (byte) (i % 20 + 1);
    assertThat(code(() -> new PlainTextParser().parse(binary))).isEqualTo("invalid_encoding");
    // Not valid UTF-8: read as Windows-1252 (Latin-1 and old Office exports) instead of being refused.
    assertThat(new PlainTextParser().parse(new byte[] {'N', 'a', (byte) 0xEF, 'v', 'e'})).isEqualTo("Naïve");
  }

  @Test
  void blankTextIsEmptyFile() {
    assertThat(code(() -> new PlainTextParser().parse(utf8("  \n\t")))).isEqualTo("empty_file");
  }

  @Test
  void csvBecomesMarkdownTableWithEscapedCells() throws Exception {
    String out = new CsvParser().parse(utf8("name,note\nAda,\"likes a|b\"\nLin,\"two\nlines\"\n"));
    assertThat(out).isEqualTo("| name | note |\n| --- | --- |\n| Ada | likes a\\|b |\n| Lin | two<br>lines |");
  }

  @Test
  void csvPadsRaggedRows() throws Exception {
    String out = new CsvParser().parse(utf8("a,b,c\n1,2\n"));
    assertThat(out).contains("| 1 | 2 |  |");
  }

  @Test
  void headerOnlyCsvIsStillATable() throws Exception {
    assertThat(new CsvParser().parse(utf8("a,b\n"))).isEqualTo("| a | b |\n| --- | --- |");
  }

  @Test
  void emptyCsvFails() {
    assertThat(code(() -> new CsvParser().parse(utf8("\n\n")))).isEqualTo("empty_file");
  }

  @Test
  void jsonIsPrettyPrintedInsideAFence() throws Exception {
    String out = new JsonParser().parse(utf8("{\"a\":1,\"b\":[true,null]}"));
    assertThat(out).startsWith("```json\n{").endsWith("}\n```").contains("\n  \"a\" : 1");
  }

  @Test
  void malformedJsonFails() {
    assertThat(code(() -> new JsonParser().parse(utf8("{\"a\":")))).isEqualTo("corrupt_file");
  }

  @Test
  void registryMapsExtensionsToTypes() {
    assertThat(ParserRegistry.typeFor("Report.MD")).isEqualTo("md");
    assertThat(ParserRegistry.typeFor("notes.txt")).isEqualTo("text");
    assertThat(ParserRegistry.typeFor("a.csv")).isEqualTo("csv");
    assertThatThrownBy(() -> ParserRegistry.typeFor("evil.exe")).isInstanceOf(ParseException.class);
  }
}
