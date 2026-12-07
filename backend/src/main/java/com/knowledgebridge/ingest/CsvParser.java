package com.knowledgebridge.ingest;

import java.io.IOException;
import java.io.StringReader;
import java.util.ArrayList;
import java.util.List;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;

public class CsvParser implements DocumentParser {
  static final int MAX_ROWS = 200_000;

  @Override
  public String parse(byte[] data) {
    String text = PlainTextParser.decode(data);
    List<List<String>> rows = new ArrayList<>();
    try (CSVParser parser = CSVFormat.DEFAULT.builder().setDelimiter(delimiter(text)).setIgnoreEmptyLines(true).get()
        .parse(new StringReader(text))) {
      for (CSVRecord record : parser) {
        if (rows.size() >= MAX_ROWS) throw new ParseException("too_large");
        rows.add(record.toList());
      }
    } catch (IOException | IllegalStateException e) {
      throw new ParseException("corrupt_file", e);
    }
    if (rows.isEmpty()) throw new ParseException("empty_file");
    return MarkdownTables.render(rows);
  }

  /** The separator used most consistently in the first lines: comma, semicolon (European Excel), tab or pipe. */
  static char delimiter(String text) {
    String[] lines = text.lines().filter(line -> !line.isBlank()).limit(20).toArray(String[]::new);
    char best = ',';
    double bestScore = 0;
    for (char candidate : new char[] {',', ';', '\t', '|'}) {
      int[] counts = java.util.Arrays.stream(lines).mapToInt(line -> (int) line.chars().filter(c -> c == candidate).count()).toArray();
      if (counts.length == 0 || counts[0] == 0) continue;
      long same = java.util.Arrays.stream(counts).filter(count -> count == counts[0]).count();
      double score = counts[0] * ((double) same / counts.length);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  }
}
