package com.knowledgebridge.ingest;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Looks at the first bytes of an upload instead of trusting its name. A program or archive renamed to .txt, a zip bomb inside
 * a .docx and similar files are refused with the stable code {@code unsafe_file} before any parser reads them.
 */
final class FileSniffer {
  static final long MAX_UNCOMPRESSED = 256L * 1024 * 1024;
  static final int MAX_ENTRIES = 5000;
  static final long MAX_RATIO = 200;

  private static final Set<String> TEXT_TYPES = Set.of("text", "md", "csv", "json", "vtt", "srt");

  private FileSniffer() {}

  private static boolean starts(byte[] data, int... magic) {
    if (data.length < magic.length) return false;
    for (int i = 0; i < magic.length; i++) if ((data[i] & 0xff) != magic[i]) return false;
    return true;
  }

  /** Programs and archives: never a document, whatever the file name says. */
  private static boolean executableOrArchive(byte[] d) {
    return starts(d, 'M', 'Z') || starts(d, 0x7f, 'E', 'L', 'F') || starts(d, 0xCF, 0xFA, 0xED, 0xFE) || starts(d, 0xCE, 0xFA, 0xED, 0xFE)
        || starts(d, 0xFE, 0xED, 0xFA, 0xCE) || starts(d, 0xFE, 0xED, 0xFA, 0xCF) || starts(d, 0xCA, 0xFE, 0xBA, 0xBE)
        || starts(d, 0x1f, 0x8b) || starts(d, '7', 'z', 0xBC, 0xAF) || starts(d, 'R', 'a', 'r', '!');
  }

  private static boolean zip(byte[] d) {
    return starts(d, 'P', 'K', 3, 4);
  }

  private static boolean pdf(byte[] d) {
    return starts(d, '%', 'P', 'D', 'F', '-');
  }

  /** PNG, JPEG, GIF, BMP, TIFF or WebP, by their first bytes. */
  private static boolean image(byte[] d) {
    return starts(d, 0x89, 'P', 'N', 'G') || starts(d, 0xFF, 0xD8, 0xFF) || starts(d, 'G', 'I', 'F', '8') || starts(d, 'B', 'M')
        || starts(d, 'I', 'I', 0x2A, 0) || starts(d, 'M', 'M', 0, 0x2A)
        || (starts(d, 'R', 'I', 'F', 'F') && d.length > 12 && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P');
  }

  private static boolean ole2(byte[] d) {
    return starts(d, 0xD0, 0xCF, 0x11, 0xE0);
  }

  /** Throws {@link ParseException} with code unsafe_file when the bytes cannot be what the type claims. */
  static void check(String type, byte[] data) {
    if (executableOrArchive(data)) throw new ParseException("unsafe_file");
    if (TEXT_TYPES.contains(type) && (zip(data) || pdf(data) || ole2(data))) throw new ParseException("unsafe_file");
    if (("docx".equals(type) || "xlsx".equals(type) || "pptx".equals(type)) && zip(data)) checkZip(data);
    if ("xlsx".equals(type) && !zip(data) && !ole2(data)) throw new ParseException("unsafe_file");
    if ("pptx".equals(type) && !zip(data)) throw new ParseException("unsafe_file");
    if ("image".equals(type) && !image(data)) throw new ParseException("unsafe_file");
  }

  /** Counts entries and unpacked bytes without keeping them: a small file that unpacks to gigabytes is refused. */
  private static void checkZip(byte[] data) {
    long total = 0;
    int entries = 0;
    byte[] buffer = new byte[8192];
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(data))) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        if (++entries > MAX_ENTRIES) throw new ParseException("unsafe_file");
        if (entry.getName().contains("..") || entry.getName().startsWith("/")) throw new ParseException("unsafe_file");
        int read;
        while ((read = zip.read(buffer)) > 0) {
          total += read;
          if (total > MAX_UNCOMPRESSED || total > Math.max(1, data.length) * MAX_RATIO) throw new ParseException("unsafe_file");
        }
      }
    } catch (IOException e) {
      // damaged archive: the parser reports it as corrupt_file
    }
  }
}
