package com.knowledgebridge.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.ingest.ParserRegistry;
import com.knowledgebridge.media.TranscriptMarkdown.Segment;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class CaptionParserTest {
  private static final String TEAMS_VTT = """
      WEBVTT

      0f1c2d3e-1
      00:00:01.250 --> 00:00:04.000
      <v Priya Shah>Welcome everyone, this is the Q3 planning call.</v>

      0f1c2d3e-2
      00:00:04.500 --> 00:00:09.000
      <v Priya Shah>First item is the database migration.</v>

      0f1c2d3e-3
      00:01:05.000 --> 00:01:09.000
      <v Tom Lee>The migration finishes on <b>Friday</b> &amp; needs a freeze.</v>
      """;

  @Test
  void teamsTranscriptKeepsSpeakersAndStartTimes() {
    String markdown = new CaptionParser().parse(TEAMS_VTT.getBytes(StandardCharsets.UTF_8));
    assertThat(markdown).startsWith("[00:00:01] **Priya Shah:** Welcome everyone, this is the Q3 planning call. First item is the database migration.");
    assertThat(markdown).contains("[00:01:05] **Tom Lee:** The migration finishes on Friday & needs a freeze.");
    assertThat(markdown.split("\n\n")).hasSize(2);
  }

  @Test
  void subRipWithCommaMillisecondsAndNoSpeaker() {
    String srt = "1\r\n00:00:02,000 --> 00:00:03,500\r\nHello there\r\n\r\n2\r\n01:02:03,000 --> 01:02:05,000\r\nLate line\r\n";
    List<Segment> segments = CaptionParser.segments(srt);
    assertThat(segments).extracting(Segment::start).containsExactly(2.0, 3723.0);
    assertThat(segments.get(0).speaker()).isNull();
    assertThat(new CaptionParser().parse(srt.getBytes(StandardCharsets.UTF_8))).contains("[01:02:03] Late line");
  }

  @Test
  void byteOrderMarkAndShortStampsAreAccepted() {
    String vtt = "﻿WEBVTT\n\n01:15.000 --> 01:17.000\nShort form stamp\n";
    assertThat(new CaptionParser().parse(vtt.getBytes(StandardCharsets.UTF_8))).isEqualTo("[00:01:15] Short form stamp");
  }

  @Test
  void captionWithoutCuesIsEmpty() {
    assertThatThrownBy(() -> new CaptionParser().parse("WEBVTT\n\nNOTE nothing here\n".getBytes(StandardCharsets.UTF_8)))
        .isInstanceOf(ParseException.class).hasFieldOrPropertyWithValue("code", "empty_file");
  }

  @Test
  void registryRoutesCaptionsAndRefusesExecutablesNamedVtt() {
    assertThat(ParserRegistry.typeFor("meeting.VTT")).isEqualTo("vtt");
    assertThat(ParserRegistry.typeFor("film.srt")).isEqualTo("srt");
    byte[] program = {'M', 'Z', 0, 0};
    assertThatThrownBy(() -> ParserRegistry.parse("vtt", program)).isInstanceOf(ParseException.class)
        .hasFieldOrPropertyWithValue("code", "unsafe_file");
  }

  @Test
  void transcriptParagraphsBreakEveryThirtySecondsAndEscapeHtml() {
    String markdown = TranscriptMarkdown.render(List.of(new Segment(0, 5, null, "one <script>"), new Segment(10, 12, null, "two"),
        new Segment(31, 33, null, "three"), new Segment(40, 41, null, "  ")));
    assertThat(markdown).isEqualTo("[00:00:00] one &lt;script&gt; two\n\n[00:00:31] three");
    assertThat(TranscriptMarkdown.stamp(3725.9)).isEqualTo("[01:02:05]");
  }

  @Test
  void mediaTypesDecideByExtensionAndMime() {
    assertThat(MediaTypes.kindFor("Call.MP4")).contains("video");
    assertThat(MediaTypes.kindFor("memo.m4a")).contains("audio");
    assertThat(MediaTypes.kindFor("notes.txt")).isEmpty();
    assertThat(MediaTypes.mimeFor("x.mkv")).isEqualTo("video/x-matroska");
    assertThat(MediaTypes.isMediaMime("audio/mpeg")).isTrue();
    assertThat(MediaTypes.isMediaMime("application/pdf")).isFalse();
  }
}
