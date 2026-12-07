package com.knowledgebridge.query;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.Passage;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * A cross-encoder reranker on this machine (tools/rerank/server.py, cross-encoder/ms-marco-MiniLM-L-6-v2 through ONNX,
 * about 100 MB). It reads the question and each candidate passage together, which ranks far more precisely than the
 * index's similarity scores, and reorders the retrieved items by their best passage. Nothing leaves the machine. The
 * process starts on first use and stops after 10 idle minutes; while it is starting, search keeps the index order, so a
 * question never waits for it. Switch: app setting retrieval_local_rerank (on by default).
 */
@Component
public class LocalReranker {
  private static final Logger log = LoggerFactory.getLogger(LocalReranker.class);
  static final String SETTING = "retrieval_local_rerank";
  static final int MAX_PASSAGES = 12;
  /** Measured 2026-11-17: 30 passages of 1,800 characters took 3.1 s on CPU; 12 of 700 keep a rerank well under a second. */
  static final int CLIP_CHARS = 700;

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final int port;
  private final String python;
  private final String script;
  private final long idleMillis;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
  private Process process;
  private volatile long lastUse;

  /** Settings under kb.rerank.*; the defaults use the transcription environment tools/media/.venv. */
  public LocalReranker(JdbcClient jdbc, ObjectMapper mapper, @Value("${kb.rerank.port:8766}") int port,
      @Value("${kb.rerank.python:}") String python, @Value("${kb.rerank.script:../tools/rerank/server.py}") String script,
      @Value("${kb.rerank.idle-minutes:10}") int idleMinutes) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.port = port;
    this.python = python.isBlank() ? com.knowledgebridge.media.MediaProperties.defaultPython() : python.strip();
    this.script = Path.of(script).toAbsolutePath().normalize().toString();
    this.idleMillis = Math.max(1, idleMinutes) * 60_000L;
  }

  /** Whether the switch is on (it is unless an administrator turned it off). */
  public boolean enabled() {
    return jdbc.sql("SELECT value FROM app_settings WHERE key = :k").param("k", SETTING).query(String.class).optional()
        .map(v -> !"false".equals(v)).orElse(true);
  }

  private boolean ready() {
    try {
      HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/health"))
          .timeout(Duration.ofSeconds(1)).GET().build(), HttpResponse.BodyHandlers.ofString());
      return r.statusCode() == 200 && mapper.readTree(r.body()).path("ready").asBoolean(false);
    } catch (IOException e) {
      return false;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return false;
    }
  }

  private synchronized void startInBackground() {
    if (process != null && process.isAlive()) return;
    if (!Files.isRegularFile(Path.of(script)) || "python".equals(python)) return;
    try {
      process = new ProcessBuilder(List.of(python, "-I", script, "--port", Integer.toString(port)))
          .redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
      process.getOutputStream().close();
      lastUse = System.currentTimeMillis();
      Thread warm = new Thread(this::warmUp, "rerank-warmup");
      warm.setDaemon(true);
      warm.start();
    } catch (IOException e) {
      log.info("Local reranker could not start: {}", e.getMessage());
    }
  }

  /** Loads the model once the process listens (up to a minute), so the next question is reranked at full speed. */
  private void warmUp() {
    for (int i = 0; i < 60; i++) {
      try {
        score("warm up", List.of("warm up"));
        return;
      } catch (RuntimeException e) {
        try {
          Thread.sleep(1000);
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
          return;
        }
      }
    }
  }

  private List<Double> score(String query, List<String> passages) {
    try {
      String body = mapper.writeValueAsString(Map.of("query", query, "passages", passages));
      HttpRequest request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/rerank")).timeout(Duration.ofSeconds(10))
          .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build();
      HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() != 200) throw new IllegalStateException("status " + response.statusCode());
      JsonNode scores = mapper.readTree(response.body()).path("scores");
      if (scores.size() != passages.size()) throw new IllegalStateException("wrong number of scores");
      List<Double> out = new ArrayList<>();
      for (JsonNode s : scores) out.add(s.asDouble());
      return out;
    } catch (IOException e) {
      throw new IllegalStateException(e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(e);
    }
  }

  /**
   * Reorders {@code hits} by the cross-encoder score of their best passage, and the passages inside each hit too. Returns
   * the hits unchanged when switched off, still starting, or on any failure.
   */
  public List<RetrievalService.Hit> rerank(String question, List<RetrievalService.Hit> hits) {
    if (hits.size() < 2 || !enabled()) return hits;
    if (!ready()) {
      startInBackground();
      return hits;
    }
    lastUse = System.currentTimeMillis();
    List<Passage> passages = candidates(hits);
    try {
      List<Double> scores = score(question, passages.stream().map(p -> window(p.text(), question)).toList());
      Map<Passage, Double> byPassage = new HashMap<>();
      for (int i = 0; i < passages.size(); i++) byPassage.put(passages.get(i), scores.get(i));
      return reorder(hits, byPassage);
    } catch (RuntimeException e) {
      log.info("Local rerank skipped: {}", e.getClass().getSimpleName());
      return hits;
    }
  }

  /**
   * The part of a long passage the cross-encoder reads: the CLIP_CHARS window holding the most of the question's words.
   * Reading only the opening missed answers further in (live evaluation 2026-11-29, a48: the PRIORITY rule sat at
   * character 777 of a 1,394-character section; its opening scored -11.0, the window with the rule +2.4).
   */
  static String window(String text, String question) {
    if (text.length() <= CLIP_CHARS) return text;
    java.util.Set<String> words = new java.util.HashSet<>();
    for (String word : question.toLowerCase(java.util.Locale.ROOT).split("[^\\p{L}\\p{N}]+")) if (word.length() >= 3) words.add(word);
    String lower = text.toLowerCase(java.util.Locale.ROOT);
    int bestStart = 0;
    int bestHits = -1;
    for (int start = 0; start < text.length(); start += CLIP_CHARS / 2) {
      int from = Math.min(start, Math.max(0, text.length() - CLIP_CHARS));
      String part = lower.substring(from, Math.min(text.length(), from + CLIP_CHARS));
      int hits = 0;
      for (String word : words) if (part.contains(word)) hits++;
      if (hits > bestHits) { bestHits = hits; bestStart = from; }
      if (from + CLIP_CHARS >= text.length()) break;
    }
    return text.substring(bestStart, Math.min(text.length(), bestStart + CLIP_CHARS));
  }

  /**
   * The passages sent for scoring, at most MAX_PASSAGES: every item's best passage first, then each item's second, and so
   * on. Taking them in item order instead scored only the first four items (three passages each), so items five to eight
   * were never scored and always fell below them, however relevant (live evaluation 2026-11-29: a41 and a48 ranked sixth).
   */
  static List<Passage> candidates(List<RetrievalService.Hit> hits) {
    List<Passage> out = new ArrayList<>();
    int longest = hits.stream().mapToInt(hit -> hit.passages().size()).max().orElse(0);
    for (int round = 0; round < longest && out.size() < MAX_PASSAGES; round++) {
      for (RetrievalService.Hit hit : hits) {
        if (out.size() >= MAX_PASSAGES) break;
        if (round < hit.passages().size()) out.add(hit.passages().get(round));
      }
    }
    return out;
  }

  /** Orders hits by their best scored passage (unscored passages count as lowest) and passages within each hit. */
  static List<RetrievalService.Hit> reorder(List<RetrievalService.Hit> hits, Map<Passage, Double> scores) {
    Comparator<Passage> byScore = Comparator.comparingDouble((Passage p) -> scores.getOrDefault(p, Double.NEGATIVE_INFINITY)).reversed();
    List<RetrievalService.Hit> sorted = new ArrayList<>();
    for (RetrievalService.Hit hit : hits) {
      sorted.add(new RetrievalService.Hit(hit.rank(), hit.document(), hit.passages().stream().sorted(byScore).toList()));
    }
    sorted.sort(Comparator.comparingDouble((RetrievalService.Hit h) -> scores.getOrDefault(h.passages().get(0), Double.NEGATIVE_INFINITY))
        .reversed().thenComparingInt(RetrievalService.Hit::rank));
    List<RetrievalService.Hit> out = new ArrayList<>();
    for (RetrievalService.Hit hit : sorted) out.add(new RetrievalService.Hit(out.size() + 1, hit.document(), hit.passages()));
    return out;
  }

  /** Every minute: stops the process after the idle time to give its memory back. */
  @Scheduled(initialDelay = 60_000, fixedDelay = 60_000)
  public synchronized void stopWhenIdle() {
    if (process != null && process.isAlive() && System.currentTimeMillis() - lastUse > idleMillis) stop();
  }

  /** Ends the reranker process and its children at shutdown or when idle; the next question starts it again. */
  @PreDestroy
  public synchronized void stop() {
    if (process == null) return;
    process.descendants().forEach(ProcessHandle::destroy);
    process.destroy();
    process = null;
  }
}
