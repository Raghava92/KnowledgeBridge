package com.knowledgebridge.ingest;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xslf.usermodel.XMLSlideShow;
import org.apache.poi.xslf.usermodel.XSLFGroupShape;
import org.apache.poi.xslf.usermodel.XSLFNotes;
import org.apache.poi.xslf.usermodel.XSLFPictureShape;
import org.apache.poi.xslf.usermodel.XSLFShape;
import org.apache.poi.xslf.usermodel.XSLFSlide;
import org.apache.poi.xslf.usermodel.XSLFTable;
import org.apache.poi.xslf.usermodel.XSLFTableCell;
import org.apache.poi.xslf.usermodel.XSLFTableRow;
import org.apache.poi.xslf.usermodel.XSLFTextShape;

/**
 * Spreadsheets and slide decks, rendered so answers can quote them faithfully: every visible sheet as a Markdown table
 * (formulas shown as their values, dates and numbers as Excel shows them, .xlsx and old .xls alike), and every slide with
 * its title as a heading, its text, its tables, the text in its pictures (OCR), and its speaker notes.
 */
public final class OfficeParsers {
  static final int MAX_ROWS = 20_000;
  static final int MAX_COLUMNS = 60;
  static final int MAX_SLIDES = 2_000;

  private OfficeParsers() {}

  /** One "## Sheet: name" section per visible sheet, as a Markdown table whose first non-empty row is the header. */
  public static final class Xlsx implements DocumentParser {
    /** The sheets as sections; too_large past 20,000 rows, no_text when every cell is empty, encrypted_file when locked. */
    @Override
    public String parse(byte[] data) {
      try (Workbook book = WorkbookFactory.create(new ByteArrayInputStream(data))) {
        DataFormatter format = new DataFormatter();
        FormulaEvaluator evaluator = book.getCreationHelper().createFormulaEvaluator();
        StringBuilder out = new StringBuilder();
        int rows = 0;
        for (int s = 0; s < book.getNumberOfSheets(); s++) {
          if (book.isSheetHidden(s) || book.isSheetVeryHidden(s)) continue;
          Sheet sheet = book.getSheetAt(s);
          List<List<String>> table = new ArrayList<>();
          for (Row row : sheet) {
            if (++rows > MAX_ROWS) throw new ParseException("too_large");
            List<String> cells = new ArrayList<>();
            for (int c = 0; c < Math.min(MAX_COLUMNS, Math.max(0, row.getLastCellNum())); c++) {
              Cell cell = row.getCell(c);
              cells.add(cell == null ? "" : value(format, evaluator, cell));
            }
            while (!cells.isEmpty() && cells.get(cells.size() - 1).isEmpty()) cells.remove(cells.size() - 1);
            if (!cells.isEmpty()) table.add(cells);
          }
          if (table.isEmpty()) continue;
          int width = table.stream().mapToInt(List::size).max().orElse(1);
          table.forEach(row -> { while (row.size() < width) row.add(""); });
          if (out.length() > 0) out.append("\n\n");
          out.append("## Sheet: ").append(sheet.getSheetName()).append("\n\n").append(MarkdownTables.render(table));
        }
        if (out.length() == 0) throw new ParseException("no_text");
        return out.toString().strip();
      } catch (org.apache.poi.EncryptedDocumentException e) {
        throw new ParseException("encrypted_file", e);
      } catch (IOException | RuntimeException e) {
        if (e instanceof ParseException parse) throw parse;
        throw new ParseException("corrupt_file", e);
      }
    }

    private static String value(DataFormatter format, FormulaEvaluator evaluator, Cell cell) {
      try {
        return format.formatCellValue(cell, evaluator).replace('\n', ' ').strip();
      } catch (RuntimeException e) {
        // A formula POI cannot evaluate keeps the value Excel saved.
        return format.formatCellValue(cell).replace('\n', ' ').strip();
      }
    }
  }

  /** One "## Slide N: title" section per slide: its text, tables, the text in its pictures, then its speaker notes. */
  public static final class Pptx implements DocumentParser {
    /** The slides as sections; too_large past 2,000 slides, no_text when no slide has text. */
    @Override
    public String parse(byte[] data) {
      try (XMLSlideShow deck = new XMLSlideShow(new ByteArrayInputStream(data))) {
        if (deck.getSlides().size() > MAX_SLIDES) throw new ParseException("too_large");
        StringBuilder out = new StringBuilder();
        int number = 0;
        int pictures = 0;
        for (XSLFSlide slide : deck.getSlides()) {
          number++;
          StringBuilder text = new StringBuilder();
          List<byte[]> images = new ArrayList<>();
          String title = slide.getTitle() == null ? "" : slide.getTitle().strip();
          collect(slide.getShapes(), text, images, title);
          if (pictures < OcrImages.MAX_EMBEDDED && !images.isEmpty()) {
            List<byte[]> some = images.subList(0, Math.min(images.size(), OcrImages.MAX_EMBEDDED - pictures));
            pictures += some.size();
            for (String read : OcrImages.readEmbedded(some)) text.append("Text in a picture: ").append(read).append("\n\n");
          }
          XSLFNotes notes = slide.getNotes();
          if (notes != null) {
            StringBuilder said = new StringBuilder();
            for (XSLFShape shape : notes.getShapes()) {
              if (shape instanceof XSLFTextShape box && !box.getText().isBlank()) said.append(box.getText().strip()).append(' ');
            }
            if (said.length() > 0) text.append("Notes: ").append(said.toString().strip()).append("\n\n");
          }
          if (text.length() == 0 && title.isEmpty()) continue;
          if (out.length() > 0) out.append("\n");
          out.append("## Slide ").append(number).append(title.isEmpty() ? "" : ": " + title).append("\n\n").append(text);
        }
        if (out.length() == 0) throw new ParseException("no_text");
        return out.toString().strip();
      } catch (IOException | RuntimeException e) {
        if (e instanceof ParseException parse) throw parse;
        throw new ParseException("corrupt_file", e);
      }
    }

    /** Text boxes (except the title, already the heading), tables as Markdown, grouped shapes, and pictures for OCR. */
    private static void collect(List<XSLFShape> shapes, StringBuilder text, List<byte[]> images, String title) {
      for (XSLFShape shape : shapes) {
        if (shape instanceof XSLFGroupShape group) {
          collect(group.getShapes(), text, images, title);
        } else if (shape instanceof XSLFTable table) {
          List<List<String>> rows = new ArrayList<>();
          for (XSLFTableRow row : table.getRows()) {
            List<String> cells = new ArrayList<>();
            for (XSLFTableCell cell : row.getCells()) cells.add(cell.getText().replace('\n', ' ').strip());
            rows.add(cells);
          }
          if (!rows.isEmpty()) text.append(MarkdownTables.render(rows)).append("\n\n");
        } else if (shape instanceof XSLFPictureShape picture && picture.getPictureData() != null) {
          images.add(picture.getPictureData().getData());
        } else if (shape instanceof XSLFTextShape box) {
          String content = box.getText().strip();
          if (!content.isEmpty() && !content.equals(title)) text.append(content).append("\n\n");
        }
      }
    }
  }
}
