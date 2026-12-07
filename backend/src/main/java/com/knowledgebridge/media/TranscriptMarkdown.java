package com.knowledgebridge.media;

import java.util.List;
import java.util.Locale;

/**
 * Turns timed speech segments into the Markdown that is stored and indexed. Every paragraph starts with a stamp
 * {@code [hh:mm:ss]} so a retrieved chunk carries its own start time and a citation can open the recording at that second.
 * A new paragraph starts when the speaker changes or after {@link #PARAGRAPH_SECONDS} of speech.
 */
public final class TranscriptMarkdown {
  /** One piece of timed speech. {@code speaker} is null when the source or engine gives none. */
  public record Segment(double start, double end, String speaker, String text) {}

  static final double PARAGRAPH_SECONDS = 30;

  private TranscriptMarkdown() {}

  public static String stamp(double seconds) {
    long total = Math.max(0, (long) Math.floor(seconds));
    return String.format(Locale.ROOT, "[%02d:%02d:%02d]", total / 3600, (total / 60) % 60, total % 60);
  }

  public static String render(List<Segment> segments) {
    StringBuilder out = new StringBuilder();
    StringBuilder paragraph = new StringBuilder();
    String speaker = null;
    double paragraphStart = -1;
    for (Segment segment : segments) {
      String text = segment.text() == null ? "" : segment.text().replaceAll("\\s+", " ").strip();
      if (text.isEmpty()) continue;
      boolean speakerChanged = segment.speaker() != null && !segment.speaker().equals(speaker);
      if (paragraphStart < 0 || speakerChanged || segment.start() - paragraphStart >= PARAGRAPH_SECONDS) {
        flush(out, paragraph);
        paragraphStart = segment.start();
        if (segment.speaker() != null) speaker = segment.speaker();
        paragraph.append(stamp(segment.start())).append(' ');
        if (speaker != null) paragraph.append("**").append(escape(speaker)).append(":** ");
      } else {
        paragraph.append(' ');
      }
      paragraph.append(escape(text));
    }
    flush(out, paragraph);
    return out.toString().strip();
  }

  private static void flush(StringBuilder out, StringBuilder paragraph) {
    if (paragraph.isEmpty()) return;
    out.append(paragraph).append("\n\n");
    paragraph.setLength(0);
  }

  /** Speech is plain text: Markdown control characters at a line start must not turn into headings or lists. */
  private static String escape(String text) {
    return text.replace("<", "&lt;").replace(">", "&gt;");
  }
}
