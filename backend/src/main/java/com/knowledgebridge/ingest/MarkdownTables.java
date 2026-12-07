package com.knowledgebridge.ingest;

import java.util.List;

final class MarkdownTables {
  private MarkdownTables() {}

  static String cell(String value) {
    return value == null ? "" : value.strip().replace("|", "\\|").replaceAll("\\s*\\R\\s*", "<br>");
  }

  /** The first row is the header; shorter rows are padded to the widest row. */
  static String render(List<List<String>> rows) {
    int width = rows.stream().mapToInt(List::size).max().orElse(0);
    StringBuilder out = new StringBuilder();
    for (int r = 0; r < rows.size(); r++) {
      List<String> row = rows.get(r);
      out.append('|');
      for (int c = 0; c < width; c++) out.append(' ').append(c < row.size() ? cell(row.get(c)) : "").append(" |");
      out.append('\n');
      if (r == 0) {
        out.append('|');
        for (int c = 0; c < width; c++) out.append(" --- |");
        out.append('\n');
      }
    }
    return out.toString().stripTrailing();
  }
}
