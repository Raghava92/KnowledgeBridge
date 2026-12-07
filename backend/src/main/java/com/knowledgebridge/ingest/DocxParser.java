package com.knowledgebridge.ingest;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.poi.EncryptedDocumentException;
import org.apache.poi.poifs.filesystem.OfficeXmlFileException;
import org.apache.poi.poifs.filesystem.NotOLE2FileException;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.xwpf.usermodel.IBodyElement;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.apache.poi.xwpf.usermodel.XWPFTableRow;

/** Body order is kept: heading styles become #, numbered/bulleted paragraphs become -, tables become Markdown tables. */
public class DocxParser implements DocumentParser {
  private static final Pattern HEADING = Pattern.compile("(?i)^heading\\s*([1-6])$");

  @Override
  public String parse(byte[] data) {
    if (isEncryptedPackage(data)) throw new ParseException("encrypted_file");
    try (XWPFDocument document = new XWPFDocument(new ByteArrayInputStream(data))) {
      StringBuilder out = new StringBuilder();
      for (IBodyElement element : document.getBodyElements()) {
        String block = element instanceof XWPFParagraph p ? paragraph(p)
            : element instanceof XWPFTable t ? table(t) : "";
        if (block.isBlank()) continue;
        if (out.length() > 0) out.append(block.startsWith("- ") && lastLineIsItem(out) ? "\n" : "\n\n");
        out.append(block);
      }
      List<byte[]> pictures = new java.util.ArrayList<>();
      for (var picture : document.getAllPictures()) pictures.add(picture.getData());
      List<String> read = OcrImages.readEmbedded(pictures);
      if (!read.isEmpty()) {
        if (out.length() > 0) out.append("\n\n");
        out.append("## Text in pictures\n\n").append(String.join("\n\n", read));
      }
      if (out.isEmpty()) throw new ParseException("empty_file");
      return out.toString();
    } catch (EncryptedDocumentException | OfficeXmlFileException e) {
      throw new ParseException("encrypted_file", e);
    } catch (NotOLE2FileException e) {
      throw new ParseException("corrupt_file", e);
    } catch (IOException | RuntimeException e) {
      if (e instanceof ParseException parse) throw parse;
      if (e.getMessage() != null && e.getMessage().toLowerCase().contains("encrypt")) {
        throw new ParseException("encrypted_file", e);
      }
      throw new ParseException("corrupt_file", e);
    }
  }

  /** Password-protected OOXML is an OLE2 container holding an EncryptedPackage stream. */
  private static boolean isEncryptedPackage(byte[] data) {
    if (data.length < 8 || (data[0] & 0xff) != 0xD0 || (data[1] & 0xff) != 0xCF) return false;
    try (POIFSFileSystem fs = new POIFSFileSystem(new ByteArrayInputStream(data))) {
      return fs.getRoot().hasEntry("EncryptedPackage");
    } catch (IOException | RuntimeException e) {
      return false;
    }
  }

  private static boolean lastLineIsItem(StringBuilder out) {
    int start = out.lastIndexOf("\n") + 1;
    return out.substring(start).startsWith("- ");
  }

  private static String paragraph(XWPFParagraph p) {
    String text = p.getText().strip();
    if (text.isEmpty()) return "";
    String style = p.getStyle();
    if (style != null) {
      Matcher m = HEADING.matcher(style);
      if (m.matches()) return "#".repeat(Integer.parseInt(m.group(1))) + " " + text;
      if (style.equalsIgnoreCase("Title")) return "# " + text;
    }
    return p.getNumID() != null ? "- " + text : text;
  }

  private static String table(XWPFTable table) {
    List<List<String>> rows = new ArrayList<>();
    for (XWPFTableRow row : table.getRows()) {
      List<String> cells = new ArrayList<>();
      for (XWPFTableCell cell : row.getTableCells()) cells.add(cell.getText());
      rows.add(cells);
    }
    return rows.isEmpty() ? "" : MarkdownTables.render(rows);
  }
}
