package com.knowledgebridge.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import com.knowledgebridge.ingest.Ocr;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class VideoScenesTest {
  @TempDir Path work;

  @Test
  void silentVideoProducesSearchableTimestampedText() throws Exception {
    Path video = work.resolve("silent.mp4");
    int made;
    try {
      made = BoundedProcess.run(List.of("ffmpeg", "-nostdin", "-y", "-f", "lavfi", "-i",
          "color=white:s=160x96:r=2:d=2", "-c:v", "mpeg4", video.toString()),
          work, Map.of(), Duration.ofSeconds(10), line -> {}, () -> false, "fixture_timeout");
    } catch (BoundedProcess.Failed unavailable) {
      assumeTrue(!"engine_missing".equals(unavailable.code()), "ffmpeg is unavailable");
      throw unavailable;
    }
    assertThat(made).isZero();
    Ocr.Engine original = Ocr.current();
    AtomicInteger reads = new AtomicInteger();
    Ocr.install(new Ocr.Engine() {
      public boolean available() { return true; }
      public List<String> read(List<Path> images) {
        assertThat(images).allMatch(Files::isRegularFile);
        reads.incrementAndGet();
        return List.of("The shipping dashboard displays 42 releases.");
      }
    });
    try {
      String scenes = VideoScenes.extract("ffmpeg", video, work, 2, () -> false);
      assertThat(scenes).contains("Visual scene at 00:00:00", "On-screen text: The shipping dashboard displays 42 releases.")
          .doesNotContain("00:00:01");
      assertThat(reads).hasValue(2);
      try (var files = Files.list(work)) {
        assertThat(files.toList()).containsExactly(video);
      }
    } finally {
      Ocr.install(original);
    }
  }
}
