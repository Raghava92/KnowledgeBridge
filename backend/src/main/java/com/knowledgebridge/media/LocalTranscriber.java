package com.knowledgebridge.media;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.media.BoundedProcess.Failed;
import com.knowledgebridge.media.TranscriptMarkdown.Segment;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import org.springframework.stereotype.Component;

/**
 * Speech to text on this machine, so no recording ever leaves it (safe for restricted and confidential groups). Two helper
 * processes: ffmpeg turns any recording into 16 kHz mono WAV (and ffprobe reads its length), then the Python worker
 * {@code tools/media/transcribe.py} (faster-whisper) prints one JSON line per segment and a final summary line.
 */
@Component
public class LocalTranscriber {
  /** What the engine produced. {@code language} is the detected or configured language. */
  public record Result(List<Segment> segments, String language, int durationSeconds, String engine) {}

  private final MediaProperties props;
  private final ObjectMapper mapper;

  public LocalTranscriber(MediaProperties props, ObjectMapper mapper) {
    this.props = props;
    this.mapper = mapper;
  }

  /** The engine name stored with each transcript. */
  public String engine() {
    return "faster-whisper:" + props.model();
  }

  /** Reads the length of a recording in whole seconds. Throws Failed(unreadable_media) when ffprobe cannot read it. */
  public int probeSeconds(Path media, Path workDir) {
    AtomicReference<String> out = new AtomicReference<>("");
    int exit = BoundedProcess.run(List.of(props.ffprobe(), "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", media.toString()), workDir, Map.of(), Duration.ofMinutes(2),
        line -> { if (out.get().isEmpty()) out.set(line.strip()); }, () -> false, "unreadable_media");
    try {
      if (exit != 0) throw new Failed("unreadable_media", "ffprobe exit " + exit);
      return (int) Math.ceil(Double.parseDouble(out.get()));
    } catch (NumberFormatException e) {
      throw new Failed("unreadable_media", "no duration");
    }
  }

  /**
   * Transcribes {@code media}. {@code progress} receives 0 to 100; {@code cancel} stops both helpers. Temporary audio is
   * written under {@code workDir} and deleted afterwards.
   */
  public Result transcribe(Path media, Path workDir, IntConsumer progress, BooleanSupplier cancel) {
    return transcribe(media, workDir, progress, cancel, null);
  }

  /**
   * As {@link #transcribe(Path, Path, IntConsumer, BooleanSupplier)}, resumable: every finished segment is appended to
   * {@code checkpoint} (one JSON line each), and a later call with the same file starts after the last saved segment
   * instead of at the beginning. Null means no checkpoint. The caller deletes the file once the result is stored.
   */
  public Result transcribe(Path media, Path workDir, IntConsumer progress, BooleanSupplier cancel, Path checkpoint) {
    int seconds = probeSeconds(media, workDir);
    if (seconds <= 0) throw new Failed("unreadable_media", "zero length");
    if (seconds > props.maxSeconds()) throw new Failed("too_long", seconds + "s");
    Resume resume = Resume.load(checkpoint, mapper);
    double offset = resume.offset();
    if (!resume.segments().isEmpty() && offset >= seconds - 1) {
      // Paused right at the end: everything is already saved.
      return new Result(resume.segments(), resume.language() != null ? resume.language() : props.language(), seconds, engine());
    }
    Duration limit = Duration.ofSeconds((long) Math.max(1, seconds - offset) * props.timeoutFactor() + 600);
    Path wav = workDir.resolve("audio-" + System.nanoTime() + ".wav");
    try {
      List<String> command = new ArrayList<>(List.of(props.ffmpeg(), "-nostdin", "-hide_banner", "-loglevel", "error", "-y"));
      if (offset > 0) command.addAll(List.of("-ss", String.format(java.util.Locale.ROOT, "%.3f", offset)));
      command.addAll(List.of("-i", media.toString(), "-vn", "-ac", "1", "-ar", "16000",
          "-t", Integer.toString(props.maxSeconds()), "-f", "wav", wav.toString()));
      int exit = BoundedProcess.run(command, workDir, Map.of(), limit, line -> {}, cancel, "transcribe_timeout");
      if (exit != 0 || !Files.isRegularFile(wav)) throw new Failed("unreadable_media", "ffmpeg exit " + exit);
      progress.accept(0);
      int done = (int) Math.min(99, Math.round(offset * 100 / Math.max(1, seconds)));
      if (done > 0) progress.accept(done);
      return whisper(wav, workDir, seconds, limit, progress, cancel, resume, checkpoint);
    } finally {
      try {
        Files.deleteIfExists(wav);
      } catch (IOException e) {
        // a leftover temp file is removed by the next sweep of the work folder
      }
    }
  }

  /** What a checkpoint file already holds: the saved segments, the detected language and where to continue. */
  record Resume(List<Segment> segments, String language, double offset) {
    static Resume load(Path checkpoint, ObjectMapper mapper) {
      List<Segment> saved = new ArrayList<>();
      String language = null;
      if (checkpoint == null || !Files.isRegularFile(checkpoint)) return new Resume(saved, null, 0);
      try {
        for (String line : Files.readAllLines(checkpoint, java.nio.charset.StandardCharsets.UTF_8)) {
          JsonNode json = mapper.readTree(line);
          if (json.has("language")) language = json.path("language").asText(null);
          else if (json.has("start")) saved.add(new Segment(json.path("start").asDouble(), json.path("end").asDouble(),
              json.hasNonNull("speaker") ? json.path("speaker").asText() : null, json.path("text").asText("")));
        }
      } catch (IOException | JacksonException e) {
        // An unreadable checkpoint (a line cut off by a crash) is not trusted: the recording starts again from the beginning.
        return new Resume(new ArrayList<>(), null, 0);
      }
      double offset = saved.isEmpty() ? 0 : saved.get(saved.size() - 1).end();
      return new Resume(saved, language, offset);
    }
  }

  private void save(Path checkpoint, Map<String, Object> line) {
    if (checkpoint == null) return;
    try {
      Files.writeString(checkpoint, mapper.writeValueAsString(line) + "\n", java.nio.charset.StandardCharsets.UTF_8,
          java.nio.file.StandardOpenOption.CREATE, java.nio.file.StandardOpenOption.APPEND);
    } catch (IOException e) {
      // Without a checkpoint the transcription still finishes; only a resume would start from the beginning.
    }
  }

  private Result whisper(Path wav, Path workDir, int seconds, Duration limit, IntConsumer progress, BooleanSupplier cancel,
      Resume resume, Path checkpoint) {
    List<Segment> segments = new ArrayList<>(resume.segments());
    double offset = resume.offset();
    AtomicReference<String> language = new AtomicReference<>(resume.language() != null ? resume.language() : props.language());
    AtomicReference<String> error = new AtomicReference<>();
    List<String> command = new ArrayList<>(List.of(props.python(), "-I", Path.of(props.worker()).toAbsolutePath().normalize().toString(),
        "--input", wav.toString(), "--model", props.model(), "--device", props.device()));
    if (!props.language().isEmpty()) command.addAll(List.of("--language", props.language()));
    int exit = BoundedProcess.run(command, workDir, Map.of("PYTHONIOENCODING", "utf-8"), limit, line -> {
      try {
        JsonNode json = mapper.readTree(line);
        if (json.has("error")) {
          error.set(json.path("error").asText("engine_failed"));
        } else if (json.has("language")) {
          language.set(json.path("language").asText(language.get()));
          if (resume.language() == null) save(checkpoint, Map.of("language", language.get()));
        } else if (json.has("start")) {
          // Times are counted from where this run started; the saved part before it is added back.
          double start = json.path("start").asDouble() + offset;
          Segment segment = new Segment(start, json.path("end").asDouble(start - offset) + offset,
              json.hasNonNull("speaker") ? json.path("speaker").asText() : null, json.path("text").asText(""));
          segments.add(segment);
          Map<String, Object> saved = new java.util.LinkedHashMap<>();
          saved.put("start", segment.start());
          saved.put("end", segment.end());
          if (segment.speaker() != null) saved.put("speaker", segment.speaker());
          saved.put("text", segment.text());
          save(checkpoint, saved);
          progress.accept((int) Math.min(99, Math.round(start * 100 / Math.max(1, seconds))));
        }
      } catch (JacksonException e) {
        // the worker prints only JSON lines; anything else (a library warning) is ignored
      }
    }, cancel, "transcribe_timeout");
    if (error.get() != null) throw new Failed(error.get().matches("[a-z_]{3,40}") ? error.get() : "engine_failed", error.get());
    if (exit != 0) throw new Failed("engine_failed", "worker exit " + exit);
    if (segments.isEmpty()) throw new Failed("no_speech", "no segments");
    return new Result(segments, language.get(), seconds, engine());
  }
}
