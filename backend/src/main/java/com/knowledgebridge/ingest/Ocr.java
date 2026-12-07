package com.knowledgebridge.ingest;

import java.util.List;

/**
 * Reads the text in pictures for the parsers (pictures, scanned PDF pages). The parsers are plain objects, so the engine
 * the server chose at start-up is installed here once; until then, and when no engine exists, nothing is read.
 */
public final class Ocr {
  /** An OCR engine: the text of each image, in order (an empty string for an image with no text). */
  public interface Engine {
    /** True when this engine can run on this server. */
    boolean available();

    /** Reads the images (PNG/JPEG/... files); throws ParseException("ocr_failed") when the engine itself fails. */
    List<String> read(List<java.nio.file.Path> images);
  }

  private static volatile Engine engine;

  private Ocr() {}

  /** Installs the engine chosen at start-up. */
  public static void install(Engine chosen) {
    engine = chosen;
  }

  /** The installed engine when it can run, else null. */
  public static Engine current() {
    Engine chosen = engine;
    return chosen != null && chosen.available() ? chosen : null;
  }
}
