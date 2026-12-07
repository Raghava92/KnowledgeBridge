package com.knowledgebridge.ingest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;

/** An upload is judged by its bytes: renamed programs and archives, zip bombs, and parsers that never finish. */
class FileSnifferTest {
  private static String code(Runnable run) {
    try {
      run.run();
    } catch (ParseException e) {
      return e.code();
    }
    return "none";
  }

  private static byte[] bytes(int... values) {
    byte[] out = new byte[values.length + 64];
    for (int i = 0; i < values.length; i++) out[i] = (byte) values[i];
    return out;
  }

  private static byte[] zip(int entries, int bytesEach) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(out)) {
      for (int i = 0; i < entries; i++) {
        zip.putNextEntry(new ZipEntry("e" + i + ".xml"));
        zip.write(new byte[bytesEach]);
        zip.closeEntry();
      }
    }
    return out.toByteArray();
  }

  @Test
  void aProgramRenamedAsADocumentIsRefusedForEveryType() {
    byte[] exe = bytes('M', 'Z');
    byte[] elf = bytes(0x7f, 'E', 'L', 'F');
    for (String type : new String[] {"text", "md", "csv", "json", "pdf", "docx"}) {
      assertThat(code(() -> FileSniffer.check(type, exe))).as(type).isEqualTo("unsafe_file");
      assertThat(code(() -> FileSniffer.check(type, elf))).as(type).isEqualTo("unsafe_file");
    }
  }

  @Test
  void aTextFileThatIsReallyAnArchiveOrPdfIsRefused() {
    assertThat(code(() -> FileSniffer.check("text", bytes('P', 'K', 3, 4)))).isEqualTo("unsafe_file");
    assertThat(code(() -> FileSniffer.check("json", "%PDF-1.7 ...".getBytes(StandardCharsets.UTF_8)))).isEqualTo("unsafe_file");
    assertThat(code(() -> FileSniffer.check("md", bytes(0xD0, 0xCF, 0x11, 0xE0)))).isEqualTo("unsafe_file");
  }

  @Test
  void ordinaryTextAndRealDocumentsPass() throws IOException {
    assertThatCode(() -> FileSniffer.check("text", "plain notes, in any language: größe, 日本語".getBytes(StandardCharsets.UTF_8))).doesNotThrowAnyException();
    assertThatCode(() -> FileSniffer.check("csv", "a,b\n1,2\n".getBytes(StandardCharsets.UTF_8))).doesNotThrowAnyException();
    assertThatCode(() -> FileSniffer.check("pdf", "%PDF-1.7\n".getBytes(StandardCharsets.UTF_8))).doesNotThrowAnyException();
    assertThatCode(() -> FileSniffer.check("docx", zip(3, 2000))).doesNotThrowAnyException();
  }

  @Test
  void aSmallZipThatUnpacksToAHugeSizeIsRefused() throws IOException {
    byte[] bomb = zip(1, 60_000_000); // compresses to well under 1/200 of its size
    assertThat(bomb.length).isLessThan(60_000_000 / 200);
    assertThat(code(() -> FileSniffer.check("docx", bomb))).isEqualTo("unsafe_file");
  }

  @Test
  void tooManyEntriesIsRefused() throws IOException {
    assertThat(code(() -> {
      try {
        FileSniffer.check("docx", zip(FileSniffer.MAX_ENTRIES + 1, 1));
      } catch (IOException e) {
        throw new IllegalStateException(e);
      }
    })).isEqualTo("unsafe_file");
  }

  @Test
  void aDamagedZipIsLeftToTheParserToReportAsCorrupt() {
    assertThatCode(() -> FileSniffer.check("docx", bytes('P', 'K', 3, 4, 9, 9, 9))).doesNotThrowAnyException();
  }

  @Test
  void aParserThatNeverFinishesIsStoppedWithParseTimeout() {
    DocumentParser stuck = data -> {
      try {
        Thread.sleep(60_000);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
      }
      return "never";
    };
    assertThat(code(() -> ParserRegistry.parseBounded(stuck, new byte[1], 150))).isEqualTo("parse_timeout");
  }

  @Test
  void aParserFailureKeepsItsOwnCodeAndAnUnexpectedOneBecomesCorrupt() {
    assertThat(code(() -> ParserRegistry.parseBounded(data -> { throw new ParseException("empty_file"); }, new byte[1], 2000))).isEqualTo("empty_file");
    assertThat(code(() -> ParserRegistry.parseBounded(data -> { throw new IllegalStateException("boom"); }, new byte[1], 2000))).isEqualTo("corrupt_file");
    assertThat(ParserRegistry.parseBounded(data -> "ok", new byte[1], 2000)).isEqualTo("ok");
  }
}
