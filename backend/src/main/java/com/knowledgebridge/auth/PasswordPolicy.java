package com.knowledgebridge.auth;

import java.util.Locale;
import java.util.Set;

/**
 * Server-side rules for a NEW password: 12 to 75 characters from a set that every common system accepts, with at least one
 * lower-case letter, one upper-case letter, one number and one symbol. Existing passwords keep working until they are changed;
 * the SPA only checks that a value is present when signing in.
 */
public final class PasswordPolicy {
  public static final int MIN_LENGTH = 12;
  public static final int MAX_LENGTH = 75;
  /** Symbols allowed in a password. No spaces, quotes, backslashes or angle brackets, which some systems mishandle. */
  public static final String SYMBOLS = "!@#$%^&*()-_=+[]{};:,.?/~";
  private static final Set<String> COMMON = Set.of("password1234", "123456789012", "qwertyuiop12", "letmein12345",
      "administrator", "knowledgebridge");

  private PasswordPolicy() {}

  /** Returns a stable reason code, or null when the password is acceptable. */
  public static String violation(String password, String email) {
    if (password == null || password.length() < MIN_LENGTH) return "too-short";
    if (password.length() > MAX_LENGTH) return "too-long";
    boolean lower = false;
    boolean upper = false;
    boolean digit = false;
    boolean symbol = false;
    for (int i = 0; i < password.length(); i++) {
      char c = password.charAt(i);
      if (c >= 'a' && c <= 'z') lower = true;
      else if (c >= 'A' && c <= 'Z') upper = true;
      else if (c >= '0' && c <= '9') digit = true;
      else if (SYMBOLS.indexOf(c) >= 0) symbol = true;
      else return "bad-character";
    }
    if (!lower) return "needs-lowercase";
    if (!upper) return "needs-uppercase";
    if (!digit) return "needs-number";
    if (!symbol) return "needs-symbol";
    String lowerCase = password.toLowerCase(Locale.ROOT);
    if (COMMON.contains(lowerCase) || lowerCase.chars().distinct().count() < 5) return "too-common";
    if (email != null) {
      String local = email.toLowerCase(Locale.ROOT).split("@")[0];
      if (lowerCase.equals(email.toLowerCase(Locale.ROOT)) || (local.length() >= 4 && lowerCase.contains(local))) return "contains-account-name";
    }
    return null;
  }
}
