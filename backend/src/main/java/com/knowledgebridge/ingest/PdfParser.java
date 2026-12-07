package com.knowledgebridge.ingest;

import java.io.IOException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.text.PDFTextStripper;

/** One "## Page N" section per page; text-free (scanned) PDFs fail instead of indexing nothing. */
public class PdfParser implements DocumentParser {
  static final int MAX_PAGES = 20_000;

  @Override
  public String parse(byte[] data) {
    // Objects of large PDFs are cached in a temporary file, not on the heap, so a big file cannot exhaust memory.
    try (PDDocument document = Loader.loadPDF(data, "", null, null, org.apache.pdfbox.io.IOUtils.createTempFileOnlyStreamCache())) {
      if (document.isEncrypted()) throw new ParseException("encrypted_file");
      int pages = document.getNumberOfPages();
      if (pages == 0) throw new ParseException("empty_file");
      if (pages > MAX_PAGES) throw new ParseException("too_large");
      PDFTextStripper stripper = new PDFTextStripper();
      String[] texts = new String[pages];
      for (int page = 1; page <= pages; page++) {
        stripper.setStartPage(page);
        stripper.setEndPage(page);
        texts[page - 1] = stripper.getText(document).strip();
      }
      readScannedPages(document, texts);
      StringBuilder out = new StringBuilder();
      boolean anyText = false;
      for (int page = 1; page <= pages; page++) {
        String text = texts[page - 1];
        anyText |= !text.isEmpty();
        if (out.length() > 0) out.append("\n\n");
        out.append("## Page ").append(page);
        if (!text.isEmpty()) out.append("\n\n").append(text);
      }
      if (!anyText) throw new ParseException("no_text");
      return out.toString();
    } catch (InvalidPasswordException e) {
      throw new ParseException("encrypted_file", e);
    } catch (IOException | RuntimeException e) {
      if (e instanceof ParseException parse) throw parse;
      throw new ParseException("corrupt_file", e);
    }
  }

  /** A page with less text than this is treated as a scan and read with OCR (when an engine exists). */
  static final int SCANNED_BELOW = 20;

  /**
   * Scanned pages (no text layer) are rendered at 150 DPI in grey and read with OCR, at most {@link OcrService#MAX_IMAGES}
   * per file; their text is marked as read from the scan. Without an engine the pages stay as they were.
   */
  private static void readScannedPages(PDDocument document, String[] texts) throws IOException {
    Ocr.Engine engine = Ocr.current();
    if (engine == null) return;
    java.util.List<Integer> scanned = new java.util.ArrayList<>();
    for (int i = 0; i < texts.length && scanned.size() < OcrService.MAX_IMAGES; i++) {
      if (texts[i].length() < SCANNED_BELOW) scanned.add(i);
    }
    if (scanned.isEmpty()) return;
    org.apache.pdfbox.rendering.PDFRenderer renderer = new org.apache.pdfbox.rendering.PDFRenderer(document);
    java.util.List<java.nio.file.Path> images = new java.util.ArrayList<>();
    try {
      for (int index : scanned) {
        java.awt.image.BufferedImage image = renderer.renderImageWithDPI(index, 150, org.apache.pdfbox.rendering.ImageType.GRAY);
        java.nio.file.Path file = java.nio.file.Files.createTempFile("kb-scan-", ".png");
        javax.imageio.ImageIO.write(image, "png", file.toFile());
        images.add(file);
      }
      java.util.List<String> read = engine.read(images);
      for (int k = 0; k < scanned.size(); k++) {
        String text = OcrImages.tidy(read.get(k));
        if (!text.isEmpty()) texts[scanned.get(k)] = "(Text read from the scanned page.)\n\n" + text;
      }
    } catch (ParseException e) {
      // OCR is a bonus for scans: when it fails, the pages keep whatever text layer they had.
    } finally {
      images.forEach(ImageParser::deleteQuietly);
    }
  }
}
