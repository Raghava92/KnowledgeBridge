package com.knowledgebridge.ingest;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;

/**
 * TXT, MD and CSV text in any common encoding: a byte-order mark decides first (UTF-8, UTF-16 LE/BE); then strict UTF-8;
 * then UTF-16 without a mark (recognised by its zero bytes); then Windows-1252, which covers Latin-1 and old Office
 * exports. Text is normalised to NFC so the same letter is stored one way. A file that is mostly control bytes is binary
 * and refused as invalid_encoding.
 */
public class PlainTextParser implements DocumentParser {
  static String decode(byte[] data) {
    String text = guess(data);
    long control = text.chars().limit(8_192).filter(c -> c < 32 && c != '\n' && c != '\r' && c != '\t' && c != '\f').count();
    if (control > Math.max(8, Math.min(text.length(), 8_192) / 10)) throw new ParseException("invalid_encoding");
    String clean = text.startsWith("\ufeff") ? text.substring(1) : text;
    return java.text.Normalizer.normalize(clean, java.text.Normalizer.Form.NFC);
  }

  private static String guess(byte[] data) {
    if (data.length >= 3 && (data[0] & 0xff) == 0xEF && (data[1] & 0xff) == 0xBB && (data[2] & 0xff) == 0xBF) {
      return new String(data, 3, data.length - 3, StandardCharsets.UTF_8);
    }
    if (data.length >= 2 && (data[0] & 0xff) == 0xFF && (data[1] & 0xff) == 0xFE) {
      return new String(data, 2, data.length - 2, StandardCharsets.UTF_16LE);
    }
    if (data.length >= 2 && (data[0] & 0xff) == 0xFE && (data[1] & 0xff) == 0xFF) {
      return new String(data, 2, data.length - 2, StandardCharsets.UTF_16BE);
    }
    try {
      return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(data)).toString();
    } catch (CharacterCodingException e) {
      int sample = Math.min(data.length, 4_096);
      int evenZeros = 0;
      int oddZeros = 0;
      for (int i = 0; i < sample; i++) if (data[i] == 0) { if (i % 2 == 0) evenZeros++; else oddZeros++; }
      if (oddZeros > sample / 4) return new String(data, StandardCharsets.UTF_16LE);
      if (evenZeros > sample / 4) return new String(data, StandardCharsets.UTF_16BE);
      return new String(data, java.nio.charset.Charset.forName("windows-1252"));
    }
  }

  @Override
  public String parse(byte[] data) {
    String text = decode(data);
    if (text.isBlank()) throw new ParseException("empty_file");
    return text;
  }
}
