package com.knowledgebridge.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assumptions.assumeThat;

import tools.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The real engine: ffprobe, ffmpeg and faster-whisper on a 10-second spoken sample (Windows speech, English). Skipped,
 * not failed, on a machine without the engine (tools/media/requirements.txt). The first run downloads the Whisper model.
 */
class LocalTranscriberEngineTest {
  @TempDir Path work;

  private static boolean onPath(String program) {
    String path = System.getenv().getOrDefault("PATH", System.getenv().getOrDefault("Path", ""));
    for (String dir : path.split(java.io.File.pathSeparator)) {
      if (Files.isRegularFile(Path.of(dir, program + ".exe")) || Files.isRegularFile(Path.of(dir, program))) return true;
    }
    return false;
  }

  @Test
  void transcribesARealRecordingWithTimestamps() throws Exception {
    MediaProperties props = new MediaProperties(work.toString(), true, null, null, null, null, null, null, "small", "cpu", "", null);
    assumeThat(onPath("ffmpeg") && onPath("ffprobe")).as("ffmpeg installed").isTrue();
    assumeThat(props.python()).as("worker environment tools/media/.venv").isNotEqualTo("python");
    Path sample = work.resolve("planning-call.m4a");
    try (var in = getClass().getResourceAsStream("/media/planning-call.m4a")) {
      Files.copy(in, sample);
    }
    AtomicInteger lastProgress = new AtomicInteger(-1);
    LocalTranscriber.Result result = new LocalTranscriber(props, new ObjectMapper())
        .transcribe(sample, work, lastProgress::set, () -> false);

    assertThat(result.language()).isEqualTo("en");
    assertThat(result.durationSeconds()).isEqualTo(10);
    String markdown = TranscriptMarkdown.render(result.segments()).toLowerCase(java.util.Locale.ROOT);
    assertThat(markdown).startsWith("[00:00:00]").contains("planning call").contains("migration").contains("friday").contains("code freeze");
    assertThat(lastProgress.get()).isBetween(0, 99);
    try (var left = Files.list(work)) {
      assertThat(left.filter(p -> p.getFileName().toString().endsWith(".wav"))).isEmpty();
    }
  }
}
