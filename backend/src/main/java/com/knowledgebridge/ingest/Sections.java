package com.knowledgebridge.ingest;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Splits an item's Markdown into section pages for the search index, each starting with a context line (item title,
 * heading path, page or time), so a passage deep inside a long file still says where it comes from. Boundaries follow the
 * file's own structure: headings, PDF page markers ("## Page n") and transcript stamps ("[hh:mm:ss]"); a long section is
 * cut at paragraph ends. Deterministic: no model call, the same input always gives the same pages.
 */
public final class Sections {
  /** One index page: the context line plus its text. {@code path} and {@code locator} may be empty. */
  public record Section(String path, String locator, String text) {
    /** The page content sent to the index: the context line, a blank line, then the text. */
    public String page(String title) {
      StringBuilder head = new StringBuilder(title.strip());
      if (!path.isEmpty()) head.append(" › ").append(path);
      if (!locator.isEmpty()) head.append(" (").append(locator).append(')');
      return head + "\n\n" + text;
    }
  }

  /** Below the index's own chunk size, so the context line stays in every chunk it makes. */
  static final int TARGET_CHARS = 1800;
  static final int MAX_CHARS = 2400;
  static final int MIN_CHARS = 400;
  public static final int MAX_SECTIONS = 200_000;

  private static final Pattern HEADING = Pattern.compile("^(#{1,3})\\s+(.+?)\\s*#*\\s*$");
  private static final Pattern PAGE = Pattern.compile("^##\\s+Page\\s+(\\d+)\\s*$");
  private static final Pattern STAMP = Pattern.compile("^\\[(\\d{2}:\\d{2}:\\d{2})\\]", Pattern.MULTILINE);

  private Sections() {}

  private record Block(String path, String locator, StringBuilder text) {}

  /** The sections of {@code markdown}; never empty for non-blank input, at most MAX_SECTIONS. */
  public static List<Section> split(String markdown) {
    List<Block> blocks = blocks(markdown == null ? "" : markdown);
    List<Section> packed = pack(blocks, TARGET_CHARS, MAX_CHARS, true);
    // A very large item: bigger sections that may span chapters, at most eight tries, then the tail joins the last section.
    for (int round = 1, target = TARGET_CHARS * 2; packed.size() > MAX_SECTIONS && round <= 8; round++, target *= 2) {
      packed = pack(blocks, target, target * 4 / 3, false);
    }
    if (packed.size() > MAX_SECTIONS) {
      List<Section> capped = new ArrayList<>(packed.subList(0, MAX_SECTIONS - 1));
      Section tail = packed.get(MAX_SECTIONS - 1);
      String rest = String.join("\n\n", packed.subList(MAX_SECTIONS - 1, packed.size()).stream().map(Section::text).toList());
      capped.add(new Section(tail.path(), tail.locator(), rest));
      packed = capped;
    }
    return packed;
  }

  private static List<Block> blocks(String markdown) {
    List<Block> blocks = new ArrayList<>();
    String[] stack = new String[4];
    String page = "";
    Block current = new Block("", "", new StringBuilder());
    for (String line : markdown.replace("\r\n", "\n").split("\n", -1)) {
      Matcher pageMarker = PAGE.matcher(line.strip());
      Matcher heading = HEADING.matcher(line.strip());
      if (pageMarker.matches()) {
        page = "page " + pageMarker.group(1);
        blocks.add(current);
        current = new Block(path(stack), page, new StringBuilder());
        continue;
      }
      if (heading.matches()) {
        int level = heading.group(1).length();
        stack[level] = heading.group(2).strip();
        for (int i = level + 1; i < stack.length; i++) stack[i] = null;
        blocks.add(current);
        current = new Block(path(stack), page, new StringBuilder());
        continue;
      }
      current.text().append(line).append('\n');
    }
    blocks.add(current);
    return blocks.stream().filter(b -> !b.text().toString().isBlank()).toList();
  }

  private static String path(String[] stack) {
    List<String> parts = new ArrayList<>();
    for (int i = 1; i < stack.length; i++) if (stack[i] != null && !stack[i].isBlank()) parts.add(stack[i]);
    return String.join(" › ", parts);
  }

  /** Merges small neighbouring blocks under the same top heading and cuts big ones at paragraph ends. */
  private static List<Section> pack(List<Block> blocks, int target, int max, boolean strict) {
    List<Section> out = new ArrayList<>();
    String path = null;
    String locator = "";
    StringBuilder text = new StringBuilder();
    for (Block block : blocks) {
      String body = block.text().toString().strip();
      boolean sameTop = path != null && (!strict || top(path).equals(top(block.path())));
      boolean fits = text.length() + body.length() + 2 <= target;
      boolean small = !strict || text.length() < MIN_CHARS;
      if (path != null && !(sameTop && fits && small)) {
        emit(out, path, locator, text, max);
        text.setLength(0);
        path = null;
      }
      if (path == null) {
        path = block.path();
        locator = block.locator();
      }
      if (!text.isEmpty()) text.append("\n\n");
      text.append(body);
    }
    if (path != null) emit(out, path, locator, text, max);
    return out;
  }

  /** The first two heading levels: small siblings merge only under the same chapter, never across chapters. */
  private static String top(String path) {
    int first = path.indexOf(" › ");
    if (first < 0) return path;
    int second = path.indexOf(" › ", first + 3);
    return second < 0 ? path : path.substring(0, second);
  }

  private static void emit(List<Section> out, String path, String locator, StringBuilder text, int max) {
    String rest = text.toString().strip();
    while (rest.length() > max) {
      int cut = rest.lastIndexOf("\n\n", max);
      if (cut < max / 3) cut = rest.lastIndexOf(". ", max) + 1;
      if (cut < max / 3) cut = max;
      String part = rest.substring(0, cut).strip();
      out.add(new Section(path, stampOr(part, locator), part));
      rest = rest.substring(cut).strip();
    }
    if (!rest.isEmpty()) out.add(new Section(path, stampOr(rest, locator), rest));
  }

  /** A transcript section is located by the first stamp it contains. */
  private static String stampOr(String text, String locator) {
    Matcher stamp = STAMP.matcher(text);
    return stamp.find() ? "at " + stamp.group(1) : locator;
  }
}
