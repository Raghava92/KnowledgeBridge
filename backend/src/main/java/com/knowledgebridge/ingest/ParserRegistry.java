package com.knowledgebridge.ingest;

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** Maps an uploaded file name to the documents.type value and its parser. */
public final class ParserRegistry {
  /** A parser that has not finished by now is abandoned and the file fails with parse_timeout. */
  static final long PARSE_TIMEOUT_SECONDS = 600;

  private static final Map<String, String> TYPES = Map.ofEntries(
      Map.entry("txt", "text"), Map.entry("md", "md"), Map.entry("csv", "csv"), Map.entry("json", "json"), Map.entry("pdf", "pdf"),
      Map.entry("docx", "docx"), Map.entry("vtt", "vtt"), Map.entry("srt", "srt"), Map.entry("xlsx", "xlsx"), Map.entry("xls", "xlsx"),
      Map.entry("pptx", "pptx"), Map.entry("png", "image"), Map.entry("jpg", "image"), Map.entry("jpeg", "image"),
      Map.entry("gif", "image"), Map.entry("bmp", "image"), Map.entry("tif", "image"), Map.entry("tiff", "image"),
      Map.entry("webp", "image"));
  private static final Map<String, DocumentParser> PARSERS = Map.ofEntries(
      Map.entry("text", new PlainTextParser()), Map.entry("md", new PlainTextParser()), Map.entry("csv", new CsvParser()),
      Map.entry("json", new JsonParser()), Map.entry("pdf", new PdfParser()), Map.entry("docx", new DocxParser()),
      Map.entry("vtt", new com.knowledgebridge.media.CaptionParser()),
      Map.entry("srt", new com.knowledgebridge.media.CaptionParser()), Map.entry("xlsx", new OfficeParsers.Xlsx()),
      Map.entry("pptx", new OfficeParsers.Pptx()), Map.entry("image", new ImageParser()));
  /**
   * At most four parsers at once. Ingestion is one thread, so more than one only means abandoned ones are still running;
   * a fifth is refused.
   */
  private static final ExecutorService POOL = new ThreadPoolExecutor(0, 4, 30, TimeUnit.SECONDS, new SynchronousQueue<>(), runnable -> {
    Thread thread = new Thread(runnable, "document-parser");
    thread.setDaemon(true);
    return thread;
  }, new ThreadPoolExecutor.AbortPolicy());

  private ParserRegistry() {}

  public static String typeFor(String fileName) {
    int dot = fileName == null ? -1 : fileName.lastIndexOf('.');
    String type = dot < 0 ? null : TYPES.get(fileName.substring(dot + 1).toLowerCase(Locale.ROOT));
    if (type == null) throw new ParseException("unsupported_type");
    return type;
  }

  public static DocumentParser parserFor(String type) {
    DocumentParser parser = PARSERS.get(type);
    if (parser == null) throw new ParseException("unsupported_type");
    return parser;
  }

  /** Checks the real bytes, then parses with a time limit. The one way ingestion turns a stored file into Markdown. */
  public static String parse(String type, byte[] data) {
    DocumentParser parser = parserFor(type);
    FileSniffer.check(type, data);
    requireMemoryFor(data.length);
    return parseBounded(parser, data, TimeUnit.SECONDS.toMillis(PARSE_TIMEOUT_SECONDS));
  }

  /** Parsing needs up to about six times the file size while text, Markdown and index pages exist side by side. */
  static final int MEMORY_FACTOR = 6;

  /**
   * Refuses a file the server cannot hold in memory right now ({@code too_large_for_memory}, retryable later) instead of
   * letting the parse run the whole server out of memory.
   */
  static void requireMemoryFor(long bytes) {
    Runtime rt = Runtime.getRuntime();
    long free = rt.maxMemory() - (rt.totalMemory() - rt.freeMemory());
    if (bytes * MEMORY_FACTOR > free) {
      System.gc(); // one chance to reclaim before refusing
      free = rt.maxMemory() - (rt.totalMemory() - rt.freeMemory());
      if (bytes * MEMORY_FACTOR > free) throw new ParseException("too_large_for_memory");
    }
  }

  static String parseBounded(DocumentParser parser, byte[] data, long timeoutMillis) {
    Future<String> job;
    try {
      job = POOL.submit(() -> parser.parse(data));
    } catch (RejectedExecutionException e) {
      throw new ParseException("parse_timeout", e);
    }
    try {
      return job.get(timeoutMillis, TimeUnit.MILLISECONDS);
    } catch (TimeoutException e) {
      job.cancel(true);
      throw new ParseException("parse_timeout", e);
    } catch (InterruptedException e) {
      job.cancel(true);
      Thread.currentThread().interrupt();
      throw new ParseException("parse_timeout", e);
    } catch (ExecutionException e) {
      if (e.getCause() instanceof ParseException parse) throw parse;
      throw new ParseException("corrupt_file", e.getCause());
    }
  }
}
