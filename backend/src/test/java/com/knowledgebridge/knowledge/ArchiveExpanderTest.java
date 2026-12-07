package com.knowledgebridge.knowledge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.knowledgebridge.access.Rejected;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZOutputFile;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ArchiveExpanderTest {
  @TempDir Path dir;

  @Test
  void sevenZipBecomesAZipOfItsFilesWithoutEscapingPaths() throws IOException {
    Path archive = dir.resolve("reports.7z");
    try (SevenZOutputFile out = new SevenZOutputFile(archive.toFile())) {
      add7z(out, "Q3/summary.txt", "Revenue grew");
      add7z(out, "../outside.txt", "never");
      add7z(out, "notes.md", "# Notes");
    }
    assertThat(expand(archive)).containsExactly(Map.entry("Q3/summary.txt", "Revenue grew"), Map.entry("notes.md", "# Notes"));
  }

  @Test
  void tarBzip2IsReadToo() throws IOException {
    Path archive = dir.resolve("specs.tar.bz2");
    try (OutputStream file = Files.newOutputStream(archive); BZip2CompressorOutputStream bz = new BZip2CompressorOutputStream(file);
        TarArchiveOutputStream tar = new TarArchiveOutputStream(bz)) {
      byte[] body = "plan".getBytes(StandardCharsets.UTF_8);
      TarArchiveEntry entry = new TarArchiveEntry("specs/plan.txt");
      entry.setSize(body.length);
      tar.putArchiveEntry(entry);
      tar.write(body);
      tar.closeArchiveEntry();
    }
    assertThat(expand(archive)).containsExactly(Map.entry("specs/plan.txt", "plan"));
  }

  @Test
  void refusesWhatItCannotSafelyOpen() {
    assertThat(ArchiveExpander.kind("a.zip")).isNull();
    assertThat(ArchiveExpander.safePath("C:/Windows/x")).isNull();
    assertThat(ArchiveExpander.safePath("./a//b\\c.txt")).isEqualTo("a/b/c.txt");
    assertThatThrownBy(() -> ArchiveExpander.toZip(dir.resolve("x.rar"), "x.rar", dir.resolve("out.zip")))
        .isInstanceOf(Rejected.class).hasMessage("archive-unsupported");
  }

  @Test
  void aBrokenArchiveIsRejected() throws IOException {
    Path broken = Files.writeString(dir.resolve("broken.7z"), "not an archive");
    assertThatThrownBy(() -> ArchiveExpander.toZip(broken, "broken.7z", dir.resolve("out.zip")))
        .isInstanceOf(Rejected.class).hasMessage("archive-unreadable");
  }

  private static void add7z(SevenZOutputFile out, String name, String text) throws IOException {
    SevenZArchiveEntry entry = new SevenZArchiveEntry();
    entry.setName(name);
    out.putArchiveEntry(entry);
    out.write(text.getBytes(StandardCharsets.UTF_8));
    out.closeArchiveEntry();
  }

  private Map<String, String> expand(Path archive) throws IOException {
    Path zip = dir.resolve("out.zip");
    ArchiveExpander.toZip(archive, archive.getFileName().toString(), zip);
    Map<String, String> files = new LinkedHashMap<>();
    try (ZipInputStream in = new ZipInputStream(Files.newInputStream(zip))) {
      ZipEntry entry;
      while ((entry = in.getNextEntry()) != null) files.put(entry.getName(), new String(in.readAllBytes(), StandardCharsets.UTF_8));
    }
    return files;
  }
}
