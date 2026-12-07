package com.knowledgebridge.knowledge;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Stores two fingerprints of each document's text: a hash of the normalised text (equal hashes mean the same text) and a
 * SimHash of its words (a few differing bits mean almost the same text).
 */
@Component
public class ContentHashes implements org.springframework.boot.ApplicationRunner {
  private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");
  private static final int SHINGLE = 3;

  private final JdbcClient jdbc;

  /** Works on the documents table directly; hashing itself needs no database. */
  public ContentHashes(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static byte[] sha256(String text) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Case, spacing and line breaks do not make a difference; text with no letters or digits has no hash. */
  public static String hash(String text) {
    if (text == null) return null;
    String normal = text.strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    if (normal.codePoints().noneMatch(Character::isLetterOrDigit)) return null;
    return HexFormat.of().formatHex(sha256(normal));
  }

  /**
   * A 64-bit SimHash over three-word shingles of the lower-cased words: each shingle votes for or against every bit, and the
   * result keeps the bits that won. Two texts with a few words changed differ in only a few bits; unrelated texts differ in
   * about half of them. Returns null when the text has no words.
   */
  public static Long simhash(String text) {
    if (text == null) return null;
    List<String> words = new ArrayList<>();
    Matcher matcher = WORD.matcher(text.toLowerCase(Locale.ROOT));
    while (matcher.find()) words.add(matcher.group());
    if (words.isEmpty()) return null;
    int[] votes = new int[64];
    int shingles = Math.max(1, words.size() - SHINGLE + 1);
    for (int start = 0; start < shingles; start++) {
      String shingle = String.join(" ", words.subList(start, Math.min(words.size(), start + SHINGLE)));
      long bits = ByteBuffer.wrap(sha256(shingle), 0, 8).getLong();
      for (int bit = 0; bit < 64; bit++) votes[bit] += ((bits >>> bit) & 1L) == 1L ? 1 : -1;
    }
    long result = 0;
    for (int bit = 0; bit < 64; bit++) if (votes[bit] > 0) result |= 1L << bit;
    return result;
  }

  /** How many of the 64 bits differ; 0 is the same words in the same order, around 32 is unrelated text. */
  public static int distance(long first, long second) {
    return Long.bitCount(first ^ second);
  }

  /** Stores both fingerprints of {@code markdown} on the document. */
  public void record(UUID id, String markdown) {
    jdbc.sql("UPDATE documents SET content_hash = :h, simhash = :s WHERE id = :id")
        .param("h", hash(markdown)).param("s", simhash(markdown)).param("id", id).update();
  }

  @Override
  public void run(org.springframework.boot.ApplicationArguments args) {
    backfill();
  }

  /** Fingerprints the documents saved before this existed; called once at start-up, in small batches. */
  public int backfill() {
    int done = 0;
    while (true) {
      List<UUID> batch = jdbc.sql("""
          SELECT id FROM documents WHERE markdown <> ''
             AND (content_hash IS NULL OR (simhash IS NULL AND content_hash <> 'none')) LIMIT 200""")
          .query((rs, i) -> rs.getObject(1, UUID.class)).list();
      for (UUID id : batch) {
        String text = jdbc.sql("SELECT markdown FROM documents WHERE id = :id").param("id", id).query(String.class).optional().orElse("");
        String h = hash(text);
        // text with nothing to compare is marked done so the next batch moves on
        jdbc.sql("UPDATE documents SET content_hash = :h, simhash = :s WHERE id = :id")
            .param("h", h == null ? "none" : h).param("s", simhash(text)).param("id", id).update();
      }
      done += batch.size();
      if (batch.size() < 200) return done;
    }
  }
}
