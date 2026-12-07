package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.Rejected;
import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.apache.commons.compress.PasswordRequiredException;
import org.apache.commons.compress.archivers.ArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream;
import org.apache.commons.compress.compressors.xz.XZCompressorInputStream;

/**
 * Rewrites an archive the browser cannot open itself (7z, tar.xz, tar.bz2) as a plain ZIP of its files, so the upload
 * screen can add them like a chosen folder. Folders, links and devices are dropped; a path that climbs out of the archive
 * ("../x", "C:/x") is refused. Limits stop archive bombs: at most {@link #MAX_ENTRIES} files, {@link #MAX_TOTAL} bytes
 * expanded, and no more than {@link #MAX_RATIO} times the archive's own size once past {@link #RATIO_FLOOR}.
 */
final class ArchiveExpander {
  static final int MAX_ENTRIES = 5000;
  static final long MAX_TOTAL = 2L * 1024 * 1024 * 1024;
  static final long MAX_RATIO = 200;
  static final long RATIO_FLOOR = 100L * 1024 * 1024;
  /** The largest LZMA dictionary a 7z archive may ask for: a hostile header cannot make the server allocate gigabytes. */
  private static final int MEMORY_LIMIT_KIB = 512 * 1024;

  private ArchiveExpander() {}

  /** The archive kinds handled here, by file name; null for anything else. */
  static String kind(String fileName) {
    String name = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
    if (name.endsWith(".7z")) return "7z";
    if (name.endsWith(".tar.xz") || name.endsWith(".txz")) return "tar.xz";
    if (name.endsWith(".tar.bz2") || name.endsWith(".tbz2") || name.endsWith(".tbz")) return "tar.bz2";
    return null;
  }

  /** Writes the files of {@code archive} into a new ZIP at {@code zip}. Throws {@link Rejected} with a reason code. */
  static void toZip(Path archive, String fileName, Path zip) throws IOException {
    String kind = kind(fileName);
    if (kind == null) throw new Rejected("archive-unsupported");
    long budget = Files.size(archive) * MAX_RATIO;
    try (OutputStream out = Files.newOutputStream(zip); ZipOutputStream writer = new ZipOutputStream(out)) {
      writer.setLevel(Deflater.BEST_SPEED);
      Limits limits = new Limits(Math.max(budget, RATIO_FLOOR));
      if (kind.equals("7z")) sevenZip(archive, writer, limits);
      else tar(archive, kind, writer, limits);
      if (limits.files == 0) throw new Rejected("archive-empty");
    } catch (PasswordRequiredException e) {
      throw new Rejected("archive-encrypted");
    } catch (IOException e) {
      throw new Rejected(e instanceof org.apache.commons.compress.MemoryLimitException ? "archive-too-large" : "archive-unreadable");
    }
  }

  private static void sevenZip(Path archive, ZipOutputStream writer, Limits limits) throws IOException {
    try (SevenZFile file = SevenZFile.builder().setPath(archive).setMaxMemoryLimitKiB(MEMORY_LIMIT_KIB).get()) {
      SevenZArchiveEntry entry;
      while ((entry = file.getNextEntry()) != null) {
        if (entry.isDirectory() || entry.isAntiItem() || !entry.hasStream()) continue;
        String path = safePath(entry.getName());
        if (path == null) continue;
        copy(file.getInputStream(entry), path, writer, limits);
      }
    }
  }

  private static void tar(Path archive, String kind, ZipOutputStream writer, Limits limits) throws IOException {
    try (InputStream raw = new BufferedInputStream(Files.newInputStream(archive));
        InputStream unpacked = kind.equals("tar.xz") ? new XZCompressorInputStream(raw) : new BZip2CompressorInputStream(raw);
        TarArchiveInputStream entries = new TarArchiveInputStream(unpacked)) {
      ArchiveEntry entry;
      while ((entry = entries.getNextEntry()) != null) {
        if (entry.isDirectory() || !(entry instanceof org.apache.commons.compress.archivers.tar.TarArchiveEntry tarEntry)
            || !tarEntry.isFile()) continue;
        String path = safePath(entry.getName());
        if (path == null) continue;
        copy(entries, path, writer, limits);
      }
    }
  }

  /** Copies one file into the ZIP, counting bytes as they arrive so a lying header cannot get past the limits. */
  private static void copy(InputStream in, String path, ZipOutputStream writer, Limits limits) throws IOException {
    if (++limits.files > MAX_ENTRIES) throw new Rejected("archive-too-many-files");
    writer.putNextEntry(new ZipEntry(path));
    byte[] buffer = new byte[64 * 1024];
    int read;
    while ((read = in.read(buffer)) != -1) {
      limits.bytes += read;
      if (limits.bytes > MAX_TOTAL || limits.bytes > limits.budget) throw new Rejected("archive-too-large");
      writer.write(buffer, 0, read);
    }
    writer.closeEntry();
  }

  /**
   * The entry's path with forward slashes and no empty or "." parts; null when it would leave the archive (".." or a
   * drive letter) or names nothing.
   */
  static String safePath(String name) {
    if (name == null) return null;
    List<String> kept = new ArrayList<>();
    for (String part : name.replace('\\', '/').split("/")) {
      if (part.isEmpty() || part.equals(".")) continue;
      if (part.equals("..") || part.indexOf(':') >= 0 || part.indexOf('\0') >= 0) return null;
      kept.add(part);
    }
    return kept.isEmpty() ? null : String.join("/", kept);
  }

  private static final class Limits {
    final long budget;
    int files;
    long bytes;

    Limits(long budget) {
      this.budget = budget;
    }
  }
}
