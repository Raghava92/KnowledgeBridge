package com.knowledgebridge.media;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * Runs a helper program (ffmpeg, ffprobe, the transcription worker) safely: arguments as a list, never a shell string; a
 * cleared environment with only what the program needs; a wall-clock limit; a cap on how much output is read; and the
 * whole process tree killed on timeout or cancel.
 */
public final class BoundedProcess {
  /** A helper that failed, timed out or was cancelled. {@code code} is a stable error code for the item. */
  public static final class Failed extends RuntimeException {
    private final String code;

    public Failed(String code, String detail) {
      super(detail, null, false, false);
      this.code = code;
    }

    public String code() {
      return code;
    }
  }

  static final int MAX_LINES = 500_000;
  static final int MAX_LINE_CHARS = 1_000_000;
  private static final List<String> KEEP_ENV = List.of("PATH", "Path", "SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "HOME",
      "USERPROFILE", "LOCALAPPDATA", "APPDATA", "HF_HOME", "XDG_CACHE_HOME", "CUDA_VISIBLE_DEVICES", "LANG");

  private BoundedProcess() {}

  /**
   * Runs {@code command} and passes each stdout line to {@code lines}. Returns the exit code; throws Failed with
   * {@code timeoutCode} after {@code limit}, or with {@code cancelled} when {@code cancel} turns true.
   */
  public static int run(List<String> command, Path workDir, Map<String, String> extraEnv, Duration limit,
      Consumer<String> lines, BooleanSupplier cancel, String timeoutCode) {
    ProcessBuilder builder = new ProcessBuilder(command).directory(workDir.toFile()).redirectErrorStream(false)
        .redirectError(ProcessBuilder.Redirect.DISCARD); // DISCARD is valid for output only; input is closed after start
    Map<String, String> env = builder.environment();
    Map<String, String> inherited = Map.copyOf(env);
    env.clear();
    for (String key : KEEP_ENV) if (inherited.containsKey(key)) env.put(key, inherited.get(key));
    env.putAll(extraEnv);
    Process process;
    try {
      process = builder.start();
      process.getOutputStream().close(); // the helper gets end of input at once and never waits for it
    } catch (IOException e) {
      throw new Failed("engine_missing", command.get(0));
    }
    Thread reader = new Thread(() -> drain(process.getInputStream(), lines), "media-helper-out");
    reader.setDaemon(true);
    reader.start();
    long deadline = System.nanoTime() + limit.toNanos();
    try {
      while (!process.waitFor(500, TimeUnit.MILLISECONDS)) {
        if (cancel.getAsBoolean()) {
          kill(process);
          throw new Failed("cancelled", "cancelled");
        }
        if (System.nanoTime() > deadline) {
          kill(process);
          throw new Failed(timeoutCode, "time limit");
        }
      }
      reader.join(5_000);
      return process.exitValue();
    } catch (InterruptedException e) {
      kill(process);
      Thread.currentThread().interrupt();
      throw new Failed("cancelled", "interrupted");
    }
  }

  private static void drain(InputStream in, Consumer<String> lines) {
    try (BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
      String line;
      int count = 0;
      while ((line = reader.readLine()) != null) {
        if (++count > MAX_LINES) continue;
        lines.accept(line.length() > MAX_LINE_CHARS ? line.substring(0, MAX_LINE_CHARS) : line);
      }
    } catch (IOException | RuntimeException e) {
      // the exit code tells the caller whether the run worked
    }
  }

  private static void kill(Process process) {
    process.descendants().forEach(ProcessHandle::destroyForcibly);
    process.destroyForcibly();
  }
}
