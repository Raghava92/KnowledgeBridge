package com.knowledgebridge.ingest;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.Test;

class PdfParserTest {
  private static byte[] pdf(boolean encrypt, String... pages) throws Exception {
    try (PDDocument doc = new PDDocument()) {
      for (String text : pages) {
        PDPage page = new PDPage(PDRectangle.A4);
        doc.addPage(page);
        if (!text.isEmpty()) {
          try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
            cs.beginText();
            cs.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 12);
            cs.newLineAtOffset(50, 700);
            cs.showText(text);
            cs.endText();
          }
        }
      }
      if (encrypt) {
        StandardProtectionPolicy policy = new StandardProtectionPolicy("owner-secret", "user-secret", new AccessPermission());
        policy.setEncryptionKeyLength(128);
        doc.protect(policy);
      }
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      doc.save(out);
      return out.toByteArray();
    }
  }

  private static String code(byte[] data) {
    try {
      new PdfParser().parse(data);
    } catch (ParseException e) {
      return e.code();
    }
    return "none";
  }

  @Test
  void pagesGetMarkers() throws Exception {
    String out = new PdfParser().parse(pdf(false, "Alpha refund policy", "Beta shipping policy"));
    assertThat(out).contains("## Page 1").contains("Alpha refund policy").contains("## Page 2").contains("Beta shipping policy");
    assertThat(out.indexOf("## Page 1")).isLessThan(out.indexOf("## Page 2"));
  }

  @Test
  void blankPagesInsideATextDocumentKeepTheirMarker() throws Exception {
    String out = new PdfParser().parse(pdf(false, "Only text", ""));
    assertThat(out).contains("## Page 1").contains("## Page 2");
  }

  @Test
  void pdfWithoutTextIsNoText() throws Exception {
    assertThat(code(pdf(false, "", ""))).isEqualTo("no_text");
  }

  @Test
  void encryptedPdfIsRejected() throws Exception {
    assertThat(code(pdf(true, "secret"))).isEqualTo("encrypted_file");
  }

  @Test
  void garbageIsCorrupt() {
    assertThat(code("not a pdf at all".getBytes())).isEqualTo("corrupt_file");
  }
}
