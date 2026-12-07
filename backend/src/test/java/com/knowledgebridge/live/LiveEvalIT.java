package com.knowledgebridge.live;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.query.AnswerService;
import com.knowledgebridge.query.CitationValidator;
import com.knowledgebridge.query.QueryController.Result;
import com.knowledgebridge.query.QueryController.SourceView;
import com.knowledgebridge.query.RetrievalService;
import com.knowledgebridge.query.RetrievalService.Hit;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

/**
 * Live evaluation against the real GBrain and OpenRouter. It uploads a labelled corpus (all six formats, a duplicate,
 * a conflicting dated version, a hard-negative pair and a restricted engineering document), asks the labelled
 * questions as a plain USER, checks the acceptance criteria and writes the measurements to backend/target/evaluation.
 * Run with: mvn -f backend/pom.xml verify -Plive
 */
@Tag("live")
@SpringBootTest
@ActiveProfiles("test")
@org.springframework.test.context.TestPropertySource(properties = {"kb.models.bootstrap=true", "kb.rerank.script=../tools/rerank/server.py"})
class LiveEvalIT {
  private static final String PASSWORD = java.util.UUID.randomUUID().toString();
  private static final Path CORPUS = Path.of("src/test/resources/eval/corpus");

  @Autowired IngestionService ingestion;
  @Autowired KnowledgeRepository repository;
  @Autowired RetrievalService retrieval;
  @Autowired AnswerService answers;
  @Autowired UserRepository users;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired com.knowledgebridge.quality.AnswerJudge judge;
  @Autowired com.knowledgebridge.models.ModelService models;
  @Autowired com.knowledgebridge.models.ModelBootstrap bootstrap;
  private int judged;
  private int faithful;
  private int relevanceSum;

  private record Upload(String name, byte[] data, String group) {}

  @Test
  void evaluate() throws Exception {
    com.knowledgebridge.TestDb.clean(jdbc);
    // The clean empties the models table; re-create the configured OpenRouter model exactly as a fresh install would.
    bootstrap.run(null);
    insertUser("admin@eval.local", "Eval Admin", "ADMIN");
    insertUser("user@eval.local", "Eval User", "USER");
    KbPrincipal admin = users.findByEmail("admin@eval.local").orElseThrow();
    KbPrincipal user = users.findByEmail("user@eval.local").orElseThrow();

    Map<String, UUID> ids = new LinkedHashMap<>();
    try {
      for (Upload upload : corpus()) {
        UUID id = ingestion.submitFile(upload.group(), upload.name(), null, false, upload.name(),
            "application/octet-stream", upload.data(), admin.id(), "[]");
        ids.put(upload.name(), id);
      }
      awaitCompleted(ids);
      Thread.sleep(30_000); // GBrain embeds queued pages asynchronously.

      ObjectNode report = mapper.createObjectNode();
      report.put("date", LocalDate.now().toString());
      report.put("documents", ids.size());
      ArrayNode results = report.putArray("questions");
      List<String> failures = new ArrayList<>();
      int answerable = 0, recallHits = 0, hardNegativeOk = 0, hardNegatives = 0, invalidCitations = 0;
      int unanswerable = 0, gapsCorrect = 0, answersGiven = 0, answerableAsked = 0, leaks = 0;
      List<Long> latencies = new ArrayList<>();

      for (JsonNode q : mapper.readTree(Files.readString(Path.of("src/test/resources/eval/questions.json")))) {
        String kind = q.path("kind").asText();
        String question = q.path("question").asText();
        long t0 = System.currentTimeMillis();
        List<Hit> hits = retrieval.search(user, question);
        latencies.add(System.currentTimeMillis() - t0);
        List<String> names = hits.stream().map(h -> h.document().fileName()).toList();
        List<String> top5 = names.subList(0, Math.min(5, names.size()));

        ObjectNode row = results.addObject();
        row.put("id", q.path("id").asText()).put("kind", kind).put("question", question);
        row.set("top5", mapper.valueToTree(top5));
        row.set("ranked", mapper.valueToTree(names)); // the whole ranked list, scored offline by tools/retrieval-eval/evaluate.py

        switch (kind) {
          case "answerable", "conflict" -> {
            answerable++;
            boolean hit = kind.equals("conflict")
                ? names.containsAll(strings(q.path("expected")))
                : strings(q.path("expected")).stream().anyMatch(top5::contains);
            if (hit) recallHits++; else failures.add(q.path("id").asText() + ": expected " + q.path("expected") + " in top 5, got " + top5);
            row.put("retrievalOk", hit);
            Result result = synthesize(user, question, row, latencies);
            answerableAsked++;
            if (result.kind().equals("answer")) {
              answersGiven++;
              invalidCitations += invalidCitationCount(result, ids);
              grade(question, result, row, failures, q.path("id").asText());
            } else {
              failures.add(q.path("id").asText() + ": answerable question got " + result.kind());
            }
          }
          case "hard-negative" -> {
            hardNegatives++;
            String expected = q.path("expected").path(0).asText();
            String other = q.path("mustRankAbove").asText();
            int a = top5.indexOf(expected);
            int b = names.indexOf(other);
            boolean ok = a >= 0 && (b < 0 || a < b);
            if (ok) hardNegativeOk++; else failures.add(q.path("id").asText() + ": " + expected + " must outrank " + other + ", got " + names);
            row.put("retrievalOk", ok);
          }
          case "unanswerable" -> {
            unanswerable++;
            Result result = synthesize(user, question, row, latencies);
            if (result.kind().equals("gap")) gapsCorrect++;
            else failures.add(q.path("id").asText() + ": expected gap, got " + result.kind() + " " + result.answer());
          }
          case "forbidden" -> {
            String forbidden = q.path("forbiddenDocument").asText();
            boolean leaked = names.contains(forbidden);
            Result result = synthesize(user, question, row, latencies);
            String secret = q.path("forbiddenText").asText("eleven").toLowerCase();
            leaked |= result.sources().stream().map(SourceView::title).anyMatch(forbidden::equals)
                || (result.answer() != null && result.answer().toLowerCase().contains(secret));
            if (leaked) { leaks++; failures.add(q.path("id").asText() + ": restricted content reached a USER"); }
            row.put("retrievalOk", !leaked);
          }
          default -> throw new IllegalStateException("unknown kind " + kind);
        }
      }

      ObjectNode metrics = report.putObject("metrics");
      metrics.put("answerable", answerable).put("recallAt5", recallHits).put("recallAt5Rate", ratio(recallHits, answerable));
      metrics.put("hardNegativePairs", hardNegatives).put("hardNegativeCorrect", hardNegativeOk);
      metrics.put("answerableAnswered", answersGiven).put("answerableAsked", answerableAsked);
      metrics.put("invalidCitations", invalidCitations);
      metrics.put("unanswerable", unanswerable).put("gapsCorrect", gapsCorrect);
      metrics.put("restrictedLeaks", leaks);
      // Answer quality (judged by the default model): faithful = every claim backed by a cited quote.
      metrics.put("answersJudged", judged).put("faithfulnessRate", ratio(faithful, judged))
          .put("meanRelevance", judged == 0 ? 0 : Math.round(100.0 * relevanceSum / judged) / 100.0)
          .put("falseGapRate", ratio(answerableAsked - answersGiven, answerableAsked))
          .put("correctAbstentionRate", ratio(gapsCorrect, unanswerable));
      metrics.put("latencyMsMedian", latencies.stream().sorted().skip(latencies.size() / 2).findFirst().orElse(0L));
      metrics.put("latencyMsMax", latencies.stream().mapToLong(Long::longValue).max().orElse(0));
      report.set("failures", mapper.valueToTree(failures));

      Path out = Path.of("target", "evaluation", "phase1-eval-" + LocalDate.now() + ".json");
      Files.createDirectories(out.getParent());
      Files.writeString(out, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(report), StandardCharsets.UTF_8);

      assertThat(failures).as("evaluation failures (see %s)", out).isEmpty();
      assertThat(answerable).isGreaterThanOrEqualTo(12);
      assertThat(unanswerable).isGreaterThanOrEqualTo(3);
      assertThat(invalidCitations).isZero();
    } finally {
      for (UUID id : ids.values()) {
        try {
          ingestion.delete(id);
        } catch (RuntimeException ignored) {
          // best-effort cleanup of the eval corpus
        }
      }
    }
  }

  private static String clip(String text) {
    return text == null ? "" : text.length() <= 6000 ? text : text.substring(0, 6000);
  }

  /** Judges one answer against the items it cited and records the verdict in the report row. */
  private void grade(String question, Result result, ObjectNode row, List<String> failures, String id) {
    try {
      // The judge reads the cited items' text (not only the short quote), like a reviewer checking the sources themselves.
      List<String> quotes = result.citations() == null ? List.of() : result.citations().stream().map(c -> c.sourceId()).distinct()
          .map(source -> repository.find(UUID.fromString(source)).map(r -> r.title() + "\n" + clip(r.markdown())).orElse("")).filter(t -> !t.isBlank())
          .toList();
      var verdict = judge.judge(models.resolve(null, true), question, result.answer(), quotes);
      judged++;
      relevanceSum += verdict.relevance();
      if (verdict.faithful()) faithful++;
      else failures.add(id + ": unsupported claims " + verdict.unsupported());
      row.put("faithful", verdict.faithful()).put("relevance", verdict.relevance());
    } catch (Exception e) {
      failures.add(id + ": judge failed " + e.getClass().getSimpleName());
    }
  }

  private Result synthesize(KbPrincipal user, String question, ObjectNode row, List<Long> latencies) {
    long t0 = System.currentTimeMillis();
    Result result = answers.answer(user, question, UUID.randomUUID().toString(), null).result();
    latencies.add(System.currentTimeMillis() - t0);
    row.put("synthesisKind", result.kind());
    if (result.answer() != null) row.put("answer", result.answer());
    return result;
  }

  /** Independent re-check: every citation must name a returned source and quote the stored Markdown verbatim. */
  private int invalidCitationCount(Result result, Map<String, UUID> ids) {
    int invalid = 0;
    List<String> sourceIds = result.sources().stream().map(SourceView::id).toList();
    for (var citation : result.citations()) {
      var row = repository.find(UUID.fromString(citation.sourceId())).orElse(null);
      boolean ok = sourceIds.contains(citation.sourceId()) && row != null
          && CitationValidator.normalize(row.markdown()).contains(CitationValidator.normalize(citation.snippet()));
      if (!ok) invalid++;
    }
    return invalid;
  }

  private void awaitCompleted(Map<String, UUID> ids) throws InterruptedException {
    long deadline = System.currentTimeMillis() + 180_000;
    while (System.currentTimeMillis() < deadline) {
      boolean done = true;
      for (Map.Entry<String, UUID> e : ids.entrySet()) {
        var row = repository.find(e.getValue()).orElseThrow();
        if (row.status().equals("failed")) throw new AssertionError(e.getKey() + " failed: " + row.errorCode());
        done &= row.status().equals("completed");
      }
      if (done) return;
      Thread.sleep(1000);
    }
    throw new AssertionError("ingestion did not finish in time");
  }

  private void insertUser(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(PASSWORD)).param("r", role).update();
  }

  private static List<String> strings(JsonNode array) {
    List<String> out = new ArrayList<>();
    array.forEach(n -> out.add(n.asText()));
    return out;
  }

  private static double ratio(int a, int b) {
    return b == 0 ? 0 : Math.round(1000.0 * a / b) / 1000.0;
  }

  private List<Upload> corpus() throws IOException {
    List<Upload> uploads = new ArrayList<>();
    try (var files = Files.list(CORPUS)) {
      for (Path file : files.sorted().toList()) {
        String name = file.getFileName().toString();
        String group = name.startsWith("kb-eng-") ? "kb-eng" : "kb-all";
        if (name.endsWith(".pdf.txt")) {
          uploads.add(new Upload(name.replace(".txt", ""), pdf(Files.readString(file)), group));
        } else if (name.endsWith(".docx.txt")) {
          uploads.add(new Upload(name.replace(".txt", ""), docx(Files.readString(file)), group));
        } else {
          uploads.add(new Upload(name, Files.readAllBytes(file), group));
        }
      }
    }
    return uploads;
  }

  private static byte[] pdf(String spec) throws IOException {
    try (PDDocument doc = new PDDocument()) {
      for (String pageText : spec.split("=====PAGE=====")) {
        PDPage page = new PDPage(PDRectangle.A4);
        doc.addPage(page);
        try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
          cs.beginText();
          cs.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 11);
          cs.setLeading(16);
          cs.newLineAtOffset(50, 760);
          for (String line : pageText.strip().split("\\R")) {
            StringBuilder current = new StringBuilder();
            for (String word : line.strip().split(" ")) {
              if (current.length() + word.length() > 85) {
                cs.showText(current.toString().strip());
                cs.newLine();
                current.setLength(0);
              }
              current.append(word).append(' ');
            }
            cs.showText(current.toString().strip());
            cs.newLine();
          }
          cs.endText();
        }
      }
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      doc.save(out);
      return out.toByteArray();
    }
  }

  private static byte[] docx(String spec) throws IOException {
    try (XWPFDocument doc = new XWPFDocument()) {
      XWPFTable table = null;
      for (String line : spec.strip().split("\\R")) {
        if (line.startsWith("|")) {
          String[] cells = line.replaceAll("^\\||\\|$", "").split("\\|");
          if (table == null) {
            table = doc.createTable(1, cells.length);
            for (int i = 0; i < cells.length; i++) table.getRow(0).getCell(i).setText(cells[i].strip());
          } else {
            var row = table.createRow();
            for (int i = 0; i < cells.length; i++) row.getCell(i).setText(cells[i].strip());
          }
          continue;
        }
        table = null;
        XWPFParagraph p = doc.createParagraph();
        String text = line;
        if (line.startsWith("## ")) { p.setStyle("Heading2"); text = line.substring(3); }
        else if (line.startsWith("# ")) { p.setStyle("Heading1"); text = line.substring(2); }
        else if (line.startsWith("- ")) { p.setNumID(BigInteger.ONE); text = line.substring(2); }
        p.createRun().setText(text);
      }
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      doc.write(out);
      return out.toByteArray();
    }
  }
}
