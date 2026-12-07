package com.knowledgebridge.ingest;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import javax.imageio.ImageIO;

/**
 * Prepares pictures for OCR and tidies what comes back, the cheap steps that matter most for accuracy: grey scale, small
 * images enlarged so letters are at least ~20 pixels tall, very large ones reduced (bounded memory), then noise lines
 * dropped and words broken across lines joined again. Formats Java cannot decode (such as WebP) are passed as they are.
 */
public final class OcrImages {
  static final int MIN_WIDTH = 1600;
  static final int MAX_SIDE = 4200;
  /** Pictures smaller than this are icons or bullets: not worth an OCR call. */
  static final int MIN_BYTES = 2_048;
  /** Embedded pictures read per document. */
  public static final int MAX_EMBEDDED = 20;

  private OcrImages() {}

  /** Writes the picture, prepared for OCR, to a temporary PNG (or the original bytes when it cannot be decoded). */
  static Path prepare(byte[] data) throws IOException {
    BufferedImage source = null;
    try {
      source = ImageIO.read(new ByteArrayInputStream(data));
    } catch (IOException | RuntimeException e) {
      source = null; // an unusual format: the OCR engine reads the original
    }
    Path file = Files.createTempFile("kb-ocr-", source == null ? ".img" : ".png");
    if (source == null) {
      Files.write(file, data);
      return file;
    }
    double scale = source.getWidth() < MIN_WIDTH ? Math.min(3.0, (double) MIN_WIDTH / Math.max(1, source.getWidth())) : 1.0;
    int longest = (int) Math.round(Math.max(source.getWidth(), source.getHeight()) * scale);
    if (longest > MAX_SIDE) scale *= (double) MAX_SIDE / longest;
    int width = Math.max(1, (int) Math.round(source.getWidth() * scale));
    int height = Math.max(1, (int) Math.round(source.getHeight() * scale));
    BufferedImage grey = new BufferedImage(width, height, BufferedImage.TYPE_BYTE_GRAY);
    Graphics2D g = grey.createGraphics();
    g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
    g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
    g.drawImage(source, 0, 0, width, height, java.awt.Color.WHITE, null);
    g.dispose();
    normalizeContrast(grey);
    ImageIO.write(grey, "png", file.toFile());
    return file;
  }

  /** Stretches faded scans and switches dark UI screenshots to the polarity OCR expects. */
  static void normalizeContrast(BufferedImage image) {
    var pixels = image.getRaster();
    int width = image.getWidth(), height = image.getHeight();
    int border = 0, count = 0;
    int[] bins = new int[256];
    int stride = Math.max(1, Math.min(width, height) / 120);
    for (int y = 0; y < height; y += stride) for (int x = 0; x < width; x += stride) {
      bins[pixels.getSample(x, y, 0)]++;
      count++;
    }
    int edgeSamples = 0;
    for (int x = 0; x < width; x += stride) {
      border += pixels.getSample(x, 0, 0) + pixels.getSample(x, height - 1, 0);
      edgeSamples += 2;
    }
    for (int y = 0; y < height; y += stride) {
      border += pixels.getSample(0, y, 0) + pixels.getSample(width - 1, y, 0);
      edgeSamples += 2;
    }
    boolean invert = border < 65 * edgeSamples;
    int low = 0, high = 255;
    int trim = Math.max(1, count / 200);
    for (int total = 0; low < 255 && (total += bins[low]) < trim; low++) {}
    for (int total = 0; high > 0 && (total += bins[high]) < trim; high--) {}
    boolean stretch = high - low >= 24 && high - low < 230;
    if (!invert && !stretch) return;
    int[] levels = new int[256];
    for (int value = 0; value < levels.length; value++) {
      int adjusted = stretch ? Math.clamp((value - low) * 255 / (high - low), 0, 255) : value;
      levels[value] = invert ? 255 - adjusted : adjusted;
    }
    int[] row = new int[width];
    for (int y = 0; y < height; y++) {
      pixels.getSamples(0, y, width, 1, 0, row);
      for (int x = 0; x < width; x++) row[x] = levels[row[x]];
      pixels.setSamples(0, y, width, 1, 0, row);
    }
  }

  /** Recognised text with noise lines (no letter or digit) removed and words hyphenated across lines rejoined. */
  static String tidy(String text) {
    StringBuilder out = new StringBuilder();
    for (String raw : text.replace("\r", "").split("\n")) {
      String line = raw.strip().replaceAll("[ \\t]+", " ");
      if (line.isEmpty()) {
        // A blank line keeps one paragraph break; several in a row are one break.
        boolean broken = out.length() > 1 && out.charAt(out.length() - 1) == '\n' && out.charAt(out.length() - 2) == '\n';
        if (out.length() > 0 && !broken) out.append('\n');
        continue;
      }
      if (!line.matches(".*[\\p{L}\\p{N}].*")) continue;
      if (out.length() > 1 && out.charAt(out.length() - 2) == '-' && Character.isLowerCase(line.charAt(0))) {
        out.setLength(out.length() - 2);
        out.append(line).append('\n');
        continue;
      }
      out.append(line).append('\n');
    }
    return out.toString().strip();
  }

  /**
   * Reads the text in pictures embedded in a document (slides, Word files), skipping icons; at most
   * {@link #MAX_EMBEDDED}. Empty when no engine exists or OCR fails: embedded text is a bonus, never a reason to fail.
   */
  public static List<String> readEmbedded(List<byte[]> pictures) {
    Ocr.Engine engine = Ocr.current();
    if (engine == null) return List.of();
    List<Path> files = new ArrayList<>();
    try {
      for (byte[] picture : pictures) {
        if (picture.length < MIN_BYTES) continue;
        if (files.size() >= MAX_EMBEDDED) break;
        files.add(prepare(picture));
      }
      if (files.isEmpty()) return List.of();
      return engine.read(files).stream().map(OcrImages::tidy).filter(text -> text.length() >= 3).toList();
    } catch (IOException | ParseException e) {
      return List.of();
    } finally {
      files.forEach(ImageParser::deleteQuietly);
    }
  }
}
