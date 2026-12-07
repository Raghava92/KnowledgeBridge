package com.knowledgebridge.media;

import java.nio.file.Path;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Settings of the recording pipeline ({@code kb.media.*}). Defaults: originals kept on this machine, the local Whisper-family
 * engine (faster-whisper, model {@code small}, CPU), recordings up to 2 GB and 4 hours, language detected automatically.
 *
 * @param dir where originals are stored (relative paths resolve against the working directory)
 * @param keepOriginal false deletes the original once the transcript is indexed
 * @param maxBytes largest accepted recording
 * @param maxSeconds longest accepted recording
 * @param ffmpeg ffmpeg executable
 * @param ffprobe ffprobe executable
 * @param python Python used for the transcription worker
 * @param worker path of tools/media/transcribe.py
 * @param model Whisper model name or local model folder
 * @param device cpu, cuda or auto
 * @param language ISO code, or empty for automatic detection
 * @param timeoutFactor allowed wall time as a multiple of the recording length (plus ten minutes)
 */
@ConfigurationProperties(prefix = "kb.media")
public record MediaProperties(String dir, Boolean keepOriginal, Long maxBytes, Integer maxSeconds, String ffmpeg, String ffprobe,
    String python, String worker, String model, String device, String language, Integer timeoutFactor) {
  public MediaProperties {
    dir = blank(dir) ? "data/media" : dir;
    keepOriginal = keepOriginal == null || keepOriginal;
    maxBytes = maxBytes == null ? 2L * 1024 * 1024 * 1024 : maxBytes;
    maxSeconds = maxSeconds == null ? 4 * 3600 : maxSeconds;
    ffmpeg = blank(ffmpeg) ? "ffmpeg" : ffmpeg;
    ffprobe = blank(ffprobe) ? "ffprobe" : ffprobe;
    python = blank(python) ? defaultPython() : python;
    worker = blank(worker) ? "../tools/media/transcribe.py" : worker;
    model = blank(model) ? "small" : model;
    device = blank(device) ? "cpu" : device;
    language = language == null ? "" : language.strip();
    timeoutFactor = timeoutFactor == null || timeoutFactor < 1 ? 3 : timeoutFactor;
  }

  /** The worker's own environment (tools/media/.venv, see requirements.txt) when it exists, else python on the PATH. */
  public static String defaultPython() {
    for (String candidate : new String[] {"../tools/media/.venv/Scripts/python.exe", "../tools/media/.venv/bin/python"}) {
      Path path = Path.of(candidate).toAbsolutePath().normalize();
      if (java.nio.file.Files.isRegularFile(path)) return path.toString();
    }
    return "python";
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }

  /** The storage folder as an absolute path. */
  public Path storage() {
    return Path.of(dir).toAbsolutePath().normalize();
  }
}
