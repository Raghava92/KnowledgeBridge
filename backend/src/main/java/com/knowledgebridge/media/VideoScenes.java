package com.knowledgebridge.media;

import com.knowledgebridge.ingest.ImageParser;
import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.ingest.VisualDescriptions;
import com.knowledgebridge.media.BoundedProcess.Failed;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;

/** Samples representative frames without decoding or holding an entire recording in memory. */
final class VideoScenes {
  private static final int FRAME_LIMIT = 4;

  private VideoScenes() {}

  static String extract(String ffmpeg, Path source, Path work, int duration, BooleanSupplier cancelled) {
    StringBuilder scenes = new StringBuilder();
    Set<String> seen = new HashSet<>();
    int count = Math.min(duration, FRAME_LIMIT);
    for (int i = 0; i < count; i++) {
      if (cancelled.getAsBoolean()) throw new Failed("cancelled", "cancelled");
      int second = i * duration / count;
      byte[] frame = frameAt(ffmpeg, source, work, second, cancelled);
      if (frame.length == 0) continue;
      String text = readText(frame);
      String description = VisualDescriptions.describe(frame);
      if (cancelled.getAsBoolean()) throw new Failed("cancelled", "cancelled");
      if ((text.isBlank() && description.isBlank()) || !seen.add(text + "\n" + description)) continue;
      scenes.append("\n\n## Visual scene at ").append(timestamp(second)).append("\n\n");
      if (!text.isBlank()) scenes.append("On-screen text: ").append(text).append("\n\n");
      if (!description.isBlank()) scenes.append("Visual description (model-generated): ").append(description);
    }
    return scenes.toString().stripTrailing();
  }

  private static byte[] frameAt(String ffmpeg, Path source, Path work, int second, BooleanSupplier cancelled) {
    Path frame = null;
    try {
      frame = Files.createTempFile(work, "kb-scene-", ".jpg");
      int exit = BoundedProcess.run(List.of(ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
          "-ss", Integer.toString(second), "-i", source.toString(), "-map", "0:v:0", "-frames:v", "1",
          "-vf", "scale=1280:1280:force_original_aspect_ratio=decrease", frame.toString()), work, Map.of(),
          Duration.ofSeconds(20), line -> {}, cancelled, "frame_timeout");
      return exit == 0 ? Files.readAllBytes(frame) : new byte[0];
    } catch (Failed failure) {
      if ("cancelled".equals(failure.code())) throw failure;
      return new byte[0];
    } catch (IOException failure) {
      return new byte[0];
    } finally {
      if (frame != null) try {
        Files.deleteIfExists(frame);
      } catch (IOException ignored) {
        // The recording work directory is swept periodically.
      }
    }
  }

  private static String readText(byte[] frame) {
    try {
      return ImageParser.readText(frame);
    } catch (ParseException ignored) {
      return "";
    }
  }

  private static String timestamp(int seconds) {
    return String.format(Locale.ROOT, "%02d:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60);
  }
}
