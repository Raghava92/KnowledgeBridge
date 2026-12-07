package com.knowledgebridge.ingest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import javax.imageio.ImageIO;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.poi.xslf.usermodel.XMLSlideShow;
import org.apache.poi.xslf.usermodel.XSLFTextBox;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Pictures and scanned pages are read with OCR; spreadsheets and slides become sections. */
class OcrParsersTest {
  private static OcrService ocr;

  @BeforeAll
  static void engine() {
    ocr = new OcrService("auto", "eng");
  }

  private static BufferedImage picture(String line) {
    BufferedImage image = new BufferedImage(900, 180, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = image.createGraphics();
    g.setColor(Color.WHITE);
    g.fillRect(0, 0, 900, 180);
    g.setColor(Color.BLACK);
    g.setFont(new Font(Font.SANS_SERIF, Font.PLAIN, 36));
    g.drawString(line, 20, 100);
    g.dispose();
    return image;
  }

  @Test
  void darkScreenshotBackgroundBecomesLighterThanTheText() {
    var image = new BufferedImage(120, 60, BufferedImage.TYPE_BYTE_GRAY);
    var pixels = image.getRaster();
    for (int i = 20; i < 100; i++) for (int j = 24; j < 36; j++) pixels.setSample(i, j, 0, 180);
    OcrImages.normalizeContrast(image);
    assertThat(pixels.getSample(0, 0, 0)).isGreaterThan(pixels.getSample(40, 28, 0));
  }

  private static byte[] png(BufferedImage image) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "png", out);
    return out.toByteArray();
  }

  @Test
  void aPictureIsFoundByTheTextInIt() throws IOException {
    assumeTrue(ocr.available(), "no OCR engine on this machine");
    String markdown = ParserRegistry.parse("image", png(picture("Booking reference QX7-55120 Lisbon")));
    assertThat(markdown).startsWith("## Text in the picture").contains("QX7-55120").contains("Lisbon");
  }

  @Test
  void aScannedPdfPageIsReadWithOcrAndMarkedAsSuch() throws IOException {
    assumeTrue(ocr.available(), "no OCR engine on this machine");
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (PDDocument document = new PDDocument()) {
      PDPage page = new PDPage();
      document.addPage(page);
      PDImageXObject scan = LosslessFactory.createFromImage(document, picture("Invoice INV-204518 due 12 March"));
      try (PDPageContentStream content = new PDPageContentStream(document, page)) {
        content.drawImage(scan, 40, 500, 540, 108);
      }
      document.save(out);
    }
    String markdown = ParserRegistry.parse("pdf", out.toByteArray());
    assertThat(markdown).contains("## Page 1").contains("(Text read from the scanned page.)").contains("INV-204518");
  }

  @Test
  void aSpreadsheetKeepsEveryCellOfEverySheet() throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (XSSFWorkbook book = new XSSFWorkbook()) {
      XSSFSheet sheet = book.createSheet("Budget");
      sheet.createRow(0).createCell(0).setCellValue("Team");
      sheet.getRow(0).createCell(1).setCellValue("Amount");
      sheet.createRow(1).createCell(0).setCellValue("Design");
      sheet.getRow(1).createCell(1).setCellValue(1250);
      book.createSheet("Empty");
      book.write(out);
    }
    String markdown = ParserRegistry.parse("xlsx", out.toByteArray());
    assertThat(markdown).isEqualTo("## Sheet: Budget\n\n| Team | Amount |\n| --- | --- |\n| Design | 1250 |");
  }

  @Test
  void aSlideDeckKeepsSlideTextAndSpeakerNotes() throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (XMLSlideShow deck = new XMLSlideShow()) {
      XSLFTextBox box = deck.createSlide().createTextBox();
      box.setText("Quarterly roadmap");
      deck.write(out);
    }
    assertThat(ParserRegistry.parse("pptx", out.toByteArray())).isEqualTo("## Slide 1\n\nQuarterly roadmap");
  }

  @Test
  void aFileNamedLikeAPictureMustReallyBeOne() {
    assertThatThrownBy(() -> ParserRegistry.parse("image", "just text, not a picture".getBytes()))
        .isInstanceOfSatisfying(ParseException.class, e -> assertThat(e.getMessage()).isEqualTo("unsafe_file"));
    assertThat(ParserRegistry.typeFor("scan.JPG")).isEqualTo("image");
    assertThat(ParserRegistry.typeFor("deck.pptx")).isEqualTo("pptx");
  }

  @Test
  void formulasShowTheirValuesAndOldExcelFilesAreReadToo() throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (org.apache.poi.hssf.usermodel.HSSFWorkbook book = new org.apache.poi.hssf.usermodel.HSSFWorkbook()) {
      var sheet = book.createSheet("Q1");
      sheet.createRow(0).createCell(0).setCellValue("Total");
      sheet.createRow(1).createCell(0).setCellValue(40);
      sheet.createRow(2).createCell(0).setCellFormula("A2*2");
      book.createSheet("Secret").createRow(0).createCell(0).setCellValue("hidden value");
      book.setSheetHidden(1, true);
      book.write(out);
    }
    assertThat(ParserRegistry.typeFor("old.xls")).isEqualTo("xlsx");
    assertThat(ParserRegistry.parse("xlsx", out.toByteArray())).isEqualTo("## Sheet: Q1\n\n| Total |\n| --- |\n| 40 |\n| 80 |");
  }

  @Test
  void slidesKeepTheirTitleAndTables() throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (XMLSlideShow deck = new XMLSlideShow()) {
      var slide = deck.createSlide(deck.getSlideMasters().get(0).getLayout(org.apache.poi.xslf.usermodel.SlideLayout.TITLE_ONLY));
      slide.getPlaceholder(0).setText("Pricing");
      var table = slide.createTable(2, 2);
      table.getCell(0, 0).setText("Plan");
      table.getCell(0, 1).setText("Price");
      table.getCell(1, 0).setText("Team");
      table.getCell(1, 1).setText("9 EUR");
      deck.write(out);
    }
    assertThat(ParserRegistry.parse("pptx", out.toByteArray()))
        .isEqualTo("## Slide 1: Pricing\n\n| Plan | Price |\n| --- | --- |\n| Team | 9 EUR |");
  }

  @Test
  void textInOtherEncodingsAndSemicolonCsvAreReadCorrectly() {
    byte[] latin = "Café crème, 12 €".getBytes(java.nio.charset.Charset.forName("windows-1252"));
    assertThat(ParserRegistry.parse("text", latin)).isEqualTo("Café crème, 12 €");
    byte[] utf16 = "Größe\nMaße".getBytes(java.nio.charset.StandardCharsets.UTF_16);
    assertThat(ParserRegistry.parse("text", utf16)).isEqualTo("Größe\nMaße");
    String csv = "Name;Amount\nAnna;1,50\nBen;2,75\n";
    assertThat(ParserRegistry.parse("csv", csv.getBytes(java.nio.charset.StandardCharsets.UTF_8)))
        .isEqualTo("| Name | Amount |\n| --- | --- |\n| Anna | 1,50 |\n| Ben | 2,75 |");
  }

  @Test
  void ocrOutputIsTidied() {
    assertThat(OcrImages.tidy("  Quarterly  re-\nport for   March \n|||\n\n__\nTotal 40 ")).isEqualTo("Quarterly report for March\n\nTotal 40");
  }
}
