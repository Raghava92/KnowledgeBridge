package com.knowledgebridge.integrations;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Small text helpers shared by the plugin fetchers: markup to plain text, and day/time labels for chat transcripts. */
final class Text {
  private static final Pattern BLOCKS = Pattern.compile("(?i)</(p|div|li|tr|h[1-6]|pre|blockquote)>|<br\\s*/?>|</td>|</th>");
  private static final Pattern SCRIPTS = Pattern.compile("(?is)<(script|style)[^>]*>.*?</\\1>");
  private static final Pattern CDATA = Pattern.compile("(?s)<!\\[CDATA\\[(.*?)]]>");
  private static final Pattern TAGS = Pattern.compile("<[^>]*>");
  private static final Pattern ENTITY = Pattern.compile("&(#x[0-9a-fA-F]+|#\\d+|[a-zA-Z]+);");
  static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyy-MM-dd").withZone(ZoneOffset.UTC);
  static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC);
  static final int MAX_CHARS = 500_000;

  private Text() {}

  /** Confluence storage format and Teams message bodies: structure becomes line breaks, markup is dropped, entities decoded. */
  static String html(String markup) {
    if (markup == null) return "";
    String text = SCRIPTS.matcher(markup).replaceAll("");
    text = CDATA.matcher(text).replaceAll(match -> Matcher.quoteReplacement(match.group(1).replace("<", "&lt;").replace(">", "&gt;")));
    text = BLOCKS.matcher(text).replaceAll("\n");
    text = TAGS.matcher(text).replaceAll("");
    text = decode(text);
    StringBuilder out = new StringBuilder();
    for (String line : text.split("\n")) {
      String clean = line.replace(' ', ' ').strip();
      if (!clean.isEmpty()) out.append(clean).append('\n');
    }
    String result = out.toString().strip();
    return result.length() > MAX_CHARS ? result.substring(0, MAX_CHARS) : result;
  }

  private static String decode(String text) {
    return ENTITY.matcher(text).replaceAll(match -> {
      String name = match.group(1);
      String replacement;
      switch (name) {
        case "amp" -> replacement = "&";
        case "lt" -> replacement = "<";
        case "gt" -> replacement = ">";
        case "quot" -> replacement = "\"";
        case "apos" -> replacement = "'";
        case "nbsp" -> replacement = " ";
        default -> {
          int code = -1;
          try {
            if (name.startsWith("#x")) code = Integer.parseInt(name.substring(2), 16);
            else if (name.startsWith("#")) code = Integer.parseInt(name.substring(1));
          } catch (NumberFormatException e) {
            code = -1;
          }
          replacement = code > 0 && code <= 0x10FFFF ? new String(Character.toChars(code)) : match.group();
        }
      }
      return Matcher.quoteReplacement(replacement);
    });
  }

  static String day(Instant at) {
    return DAY.format(at);
  }

  static String time(Instant at) {
    return TIME.format(at);
  }

  static String sha256Hex(String text) {
    try {
      byte[] hash = java.security.MessageDigest.getInstance("SHA-256").digest(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
      StringBuilder out = new StringBuilder();
      for (byte b : hash) out.append(String.format("%02x", b));
      return out.toString();
    } catch (java.security.NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 unavailable");
    }
  }
}
