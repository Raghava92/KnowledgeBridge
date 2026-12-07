package com.knowledgebridge.ingest;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * A picture (screenshot, photo of a page, receipt, scan): its text is read with OCR and becomes one section, so it is
 * found by any word or number in it and indexed like every other document. No OCR engine, or no text: no_text.
 */
public class ImageParser implements DocumentParser {
  /** The picture's text as one section; ocr_unavailable without an engine, no_text when it holds no text. */
  @Override
  public String parse(byte[] data) {
    Ocr.Engine engine = Ocr.current();
    String text = "";
    ParseException failure = null;
    try {
      if (engine != null) text = readText(engine, data);
    } catch (ParseException e) {
      failure = e;
    }
    String scene = VisualDescriptions.describe(data);
    if (text.isBlank() && scene.isBlank()) {
      if (failure != null) throw failure;
      throw new ParseException(engine == null ? "ocr_unavailable" : "no_text");
    }
    return (text.isBlank() ? "" : "## Text in the picture\n\n" + text + (scene.isBlank() ? "" : "\n\n"))
        + (scene.isBlank() ? "" : "## Visual description (model-generated)\n\n" + scene);
  }

  /** OCR for a screenshot or video frame, keeping layout separate from generated descriptions. */
  public static String readText(byte[] data) {
    Ocr.Engine engine = Ocr.current();
    return engine == null ? "" : readText(engine, data);
  }

  private static String readText(Ocr.Engine engine, byte[] data) {
    Path file = null;
    try {
      file = OcrImages.prepare(data);
      return OcrImages.tidy(engine.read(List.of(file)).getFirst());
    } catch (IOException e) {
      throw new ParseException("corrupt_file", e);
    } finally {
      deleteQuietly(file);
    }
  }

  static void deleteQuietly(Path file) {
    if (file == null) return;
    try {
      Files.deleteIfExists(file);
    } catch (IOException e) {
      file.toFile().deleteOnExit();
    }
  }
}
