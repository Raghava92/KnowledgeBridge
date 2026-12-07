package com.knowledgebridge.ingest;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Text recognition for pictures and scanned pages, kept light: no library is loaded into the server. It uses the first
 * engine this machine has, in order: Tesseract (the {@code tesseract} command, common on Linux servers), then the OCR
 * built into Windows 10 and 11 (through Windows PowerShell). {@code kb.ocr.engine} picks one (tesseract, windows) or
 * switches OCR off (off). One recognition runs at a time, each call has a time limit, and a batch reads at most
 * {@link #MAX_IMAGES} images, so OCR cannot crowd out the rest of the server.
 */
@Service
public class OcrService implements Ocr.Engine {
  /** Images read in one call; the PDF parser stops asking after this many scanned pages. */
  public static final int MAX_IMAGES = 60;
  static final long MAX_IMAGE_BYTES = 20L * 1024 * 1024;

  private static final Logger log = LoggerFactory.getLogger(OcrService.class);
  private static final char PAGE_BREAK = '\f';

  private final String choice;
  private final String languages;
  private final Semaphore one = new Semaphore(1);
  private volatile String engine;
  private volatile Path windowsScript;

  /** {@code engine}: auto (default), tesseract, windows or off. */
  public OcrService(@Value("${kb.ocr.engine:auto}") String engine, @Value("${kb.ocr.languages:eng}") String languages) {
    this.choice = engine == null ? "auto" : engine.strip().toLowerCase(Locale.ROOT);
    // Tesseract language packs joined with +, such as eng+deu+fra; anything else falls back to English.
    this.languages = languages != null && languages.matches("[a-z_]{3,10}(\\+[a-z_]{3,10}){0,7}") ? languages : "eng";
    Ocr.install(this);
  }

  /** True when an engine was found (decided on first use, then remembered). */
  @Override
  public boolean available() {
    return !engine().isEmpty();
  }

  /** "tesseract", "windows" or "" (none), decided once. */
  public String engine() {
    String chosen = engine;
    if (chosen != null) return chosen;
    synchronized (this) {
      if (engine == null) engine = detect();
      return engine;
    }
  }

  private String detect() {
    if (choice.equals("off")) return "";
    if (!choice.equals("windows") && runs(List.of("tesseract", "--version"), 10)) return "tesseract";
    boolean windows = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).startsWith("windows");
    if (!choice.equals("tesseract") && windows && runs(List.of("powershell.exe", "-NoProfile", "-Command", "exit 0"), 20)) {
      return "windows";
    }
    log.info("No OCR engine found; pictures and scanned pages will not be read");
    return "";
  }

  private static boolean runs(List<String> command, long seconds) {
    try {
      Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
      process.getInputStream().readAllBytes();
      return process.waitFor(seconds, TimeUnit.SECONDS) && process.exitValue() == 0;
    } catch (IOException e) {
      return false;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return false;
    }
  }

  /**
   * The text of each image, in order. Refuses more than {@link #MAX_IMAGES} images or one over 20 MB (too_large); waits up
   * to ten minutes for the one OCR slot (parse_timeout); an engine failure or overrun is ocr_failed.
   */
  @Override
  public List<String> read(List<Path> images) {
    if (images.isEmpty()) return List.of();
    if (images.size() > MAX_IMAGES) throw new ParseException("too_large");
    int sparseRetries = 6;
    for (Path image : images) {
      try {
        if (Files.size(image) > MAX_IMAGE_BYTES) throw new ParseException("too_large");
      } catch (IOException e) {
        throw new ParseException("ocr_failed", e);
      }
    }
    try {
      if (!one.tryAcquire(10, TimeUnit.MINUTES)) throw new ParseException("parse_timeout");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ParseException("parse_timeout", e);
    }
    try {
      return switch (engine()) {
        case "tesseract" -> tesseract(images);
        case "windows" -> windows(images);
        default -> throw new ParseException("ocr_unavailable");
      };
    } finally {
      one.release();
    }
  }

  private List<String> tesseract(List<Path> images) {
    List<String> out = new ArrayList<>();
    int sparseRetries = 6;
    for (Path image : images) {
      String text = tesseract(image, "3");
      if (sparseRetries > 0 && usefulCharacters(text) < 24) {
        sparseRetries--;
        try {
          String sparse = tesseract(image, "11");
          if (usefulCharacters(sparse) > usefulCharacters(text)) text = sparse;
        } catch (ParseException ignored) {
          // Keep the first pass if sparse recognition is unavailable.
        }
      }
      out.add(text);
    }
    return out;
  }

  private String tesseract(Path image, String pageMode) {
    return run(List.of("tesseract", image.toString(), "stdout", "-l", languages, "--oem", "1", "--psm", pageMode), 60).strip();
  }

  private static long usefulCharacters(String text) {
    return text.codePoints().filter(Character::isLetterOrDigit).count();
  }

  private List<String> windows(List<Path> images) {
    List<String> paths = images.stream().map(path -> path.toAbsolutePath().toString()).toList();
    if (paths.stream().anyMatch(path -> path.indexOf('|') >= 0)) throw new ParseException("ocr_failed");
    String text = run(List.of("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
        script().toString(), "-Images", String.join("|", paths)), 30 + 10L * images.size());
    List<String> pages = new ArrayList<>();
    for (String page : text.split(String.valueOf(PAGE_BREAK), -1)) pages.add(page.strip());
    while (pages.size() > images.size()) pages.remove(pages.size() - 1);
    while (pages.size() < images.size()) pages.add("");
    return pages;
  }

  private Path script() {
    Path existing = windowsScript;
    if (existing != null && Files.exists(existing)) return existing;
    try (InputStream in = OcrService.class.getResourceAsStream("/ocr/windows-ocr.ps1")) {
      if (in == null) throw new ParseException("ocr_unavailable");
      Path file = Files.createTempFile("kb-ocr-", ".ps1");
      Files.write(file, in.readAllBytes());
      file.toFile().deleteOnExit();
      windowsScript = file;
      return file;
    } catch (IOException e) {
      throw new ParseException("ocr_unavailable", e);
    }
  }

  /** Runs a command with a time limit and returns its output; a failure or overrun is ParseException ocr_failed. */
  private static String run(List<String> command, long seconds) {
    Process process = null;
    try {
      ProcessBuilder builder = new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.DISCARD);
      builder.environment().put("OMP_THREAD_LIMIT", "1"); // Tesseract on one core: OCR never takes the whole server
      process = builder.start();
      Process running = process;
      var output = java.util.concurrent.CompletableFuture.supplyAsync(() -> {
        try (InputStream in = running.getInputStream()) {
          return new String(in.readNBytes(8 * 1024 * 1024), StandardCharsets.UTF_8);
        } catch (IOException e) {
          return "";
        }
      });
      if (!process.waitFor(seconds, TimeUnit.SECONDS)) throw new ParseException("ocr_failed");
      if (process.exitValue() == 3) throw new ParseException("ocr_unavailable");
      if (process.exitValue() != 0) throw new ParseException("ocr_failed");
      return output.get(5, TimeUnit.SECONDS);
    } catch (IOException | java.util.concurrent.ExecutionException | java.util.concurrent.TimeoutException e) {
      throw new ParseException("ocr_failed", e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ParseException("ocr_failed", e);
    } finally {
      if (process != null && process.isAlive()) process.destroyForcibly();
    }
  }
}
