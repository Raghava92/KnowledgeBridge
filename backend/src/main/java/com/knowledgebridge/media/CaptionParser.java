package com.knowledgebridge.media;

import com.knowledgebridge.ingest.DocumentParser;
import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.media.TranscriptMarkdown.Segment;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads ready-made transcripts: WebVTT (including Microsoft Teams transcripts, which name the speaker in a
 * {@code <v Name>} voice tag) and SubRip (.srt). The result is the same timestamped Markdown the transcription pipeline writes.
 */
public final class CaptionParser implements DocumentParser {
  static final int MAX_CUES = 200_000;
  private static final Pattern TIMING = Pattern.compile(
      "^\\s*((?:\\d+:)?\\d{1,2}:\\d{2}[.,]\\d{1,3})\\s*-->\\s*((?:\\d+:)?\\d{1,2}:\\d{2}[.,]\\d{1,3}).*$");
  private static final Pattern VOICE = Pattern.compile("<v(?:\\.[^ >]*)?\\s+([^>]+)>");
  private static final Pattern TAG = Pattern.compile("<[^>]*>");

  @Override
  public String parse(byte[] data) {
    String text = new String(data, StandardCharsets.UTF_8);
    if (text.startsWith("﻿")) text = text.substring(1);
    List<Segment> segments = segments(text);
    if (segments.isEmpty()) throw new ParseException("empty_file");
    return TranscriptMarkdown.render(segments);
  }

  public static List<Segment> segments(String text) {
    String[] lines = text.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
    List<Segment> segments = new ArrayList<>();
    for (int i = 0; i < lines.length; i++) {
      Matcher timing = TIMING.matcher(lines[i]);
      if (!timing.matches()) continue;
      if (segments.size() >= MAX_CUES) throw new ParseException("too_large");
      double start = seconds(timing.group(1));
      double end = seconds(timing.group(2));
      StringBuilder cue = new StringBuilder();
      String speaker = null;
      while (i + 1 < lines.length && !lines[i + 1].isBlank()) {
        String line = lines[++i];
        Matcher voice = VOICE.matcher(line);
        if (voice.find() && speaker == null) speaker = voice.group(1).strip();
        cue.append(' ').append(TAG.matcher(line).replaceAll("").strip());
      }
      String clean = decode(cue.toString().strip());
      if (!clean.isEmpty()) segments.add(new Segment(start, end, speaker, clean));
    }
    return segments;
  }

  static double seconds(String stamp) {
    String[] parts = stamp.replace(',', '.').split(":");
    double total = 0;
    for (String part : parts) total = total * 60 + Double.parseDouble(part);
    return total;
  }

  private static String decode(String text) {
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ").replace("&amp;", "&");
  }
}
