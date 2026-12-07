package com.knowledgebridge.ingest;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import org.apache.poi.openxml4j.opc.OPCPackage;
import org.apache.poi.poifs.crypt.EncryptionInfo;
import org.apache.poi.poifs.crypt.EncryptionMode;
import org.apache.poi.poifs.crypt.Encryptor;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.junit.jupiter.api.Test;

class DocxParserTest {
  private static byte[] bytes(XWPFDocument doc) throws Exception {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    doc.write(out);
    doc.close();
    return out.toByteArray();
  }

  private static XWPFParagraph para(XWPFDocument doc, String style, String text) {
    XWPFParagraph p = doc.createParagraph();
    if (style != null) p.setStyle(style);
    p.createRun().setText(text);
    return p;
  }

  private static String code(byte[] data) {
    try {
      new DocxParser().parse(data);
    } catch (ParseException e) {
      return e.code();
    }
    return "none";
  }

  @Test
  void headingsListsAndTablesKeepStructureInOrder() throws Exception {
    XWPFDocument doc = new XWPFDocument();
    para(doc, "Heading1", "Leave policy");
    para(doc, null, "Employees accrue leave monthly.");
    para(doc, "Heading2", "Rules");
    XWPFParagraph item = para(doc, null, "Submit requests early");
    item.setNumID(BigInteger.ONE);
    XWPFTable table = doc.createTable(2, 2);
    table.getRow(0).getCell(0).setText("Tier");
    table.getRow(0).getCell(1).setText("Days");
    table.getRow(1).getCell(0).setText("Senior");
    table.getRow(1).getCell(1).setText("25");
    para(doc, null, "Closing remark");

    String out = new DocxParser().parse(bytes(doc));

    assertThat(out).contains("# Leave policy").contains("## Rules").contains("- Submit requests early");
    assertThat(out).contains("| Tier | Days |\n| --- | --- |\n| Senior | 25 |");
    assertThat(out.indexOf("| Tier")).isLessThan(out.indexOf("Closing remark"));
    assertThat(out.indexOf("- Submit")).isLessThan(out.indexOf("| Tier"));
  }

  @Test
  void emptyDocumentIsEmptyFile() throws Exception {
    assertThat(code(bytes(new XWPFDocument()))).isEqualTo("empty_file");
  }

  @Test
  void garbageIsCorrupt() {
    assertThat(code("plain text, not a zip".getBytes())).isEqualTo("corrupt_file");
  }

  @Test
  void passwordProtectedDocxIsEncrypted() throws Exception {
    XWPFDocument doc = new XWPFDocument();
    para(doc, null, "secret");
    byte[] plain = bytes(doc);
    POIFSFileSystem fs = new POIFSFileSystem();
    EncryptionInfo info = new EncryptionInfo(EncryptionMode.agile);
    Encryptor encryptor = info.getEncryptor();
    encryptor.confirmPassword("pw");
    try (OPCPackage pkg = OPCPackage.open(new ByteArrayInputStream(plain));
        java.io.OutputStream os = encryptor.getDataStream(fs)) {
      pkg.save(os);
    }
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    fs.writeFilesystem(out);
    assertThat(code(out.toByteArray())).isEqualTo("encrypted_file");
  }
}
