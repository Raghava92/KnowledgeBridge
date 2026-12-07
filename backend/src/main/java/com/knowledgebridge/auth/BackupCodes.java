package com.knowledgebridge.auth;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * One-time recovery codes: ten characters from an alphabet without look-alike letters (50 bits each), written
 * XXXXX-XXXXX. They are generated from a secure random source, shown once, and stored only as slow salted hashes.
 */
public final class BackupCodes {
  public static final int COUNT = 10;
  static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  private static final SecureRandom RANDOM = new SecureRandom();

  private BackupCodes() {}

  public static List<String> generate() {
    List<String> codes = new ArrayList<>();
    for (int i = 0; i < COUNT; i++) {
      StringBuilder code = new StringBuilder();
      for (int j = 0; j < 10; j++) {
        if (j == 5) code.append('-');
        code.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
      }
      codes.add(code.toString());
    }
    return codes;
  }

  /** The form that is hashed and compared: no spaces or dashes, upper case. */
  public static String normalize(String typed) {
    if (typed == null) return "";
    return typed.toUpperCase(Locale.ROOT).replaceAll("[\\s-]", "");
  }

  public static boolean looksValid(String typed) {
    return normalize(typed).matches("^[A-Z2-9]{10}$");
  }
}
