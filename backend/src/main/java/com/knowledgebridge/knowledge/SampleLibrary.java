package com.knowledgebridge.knowledge;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.ingest.IngestionService;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Five small, fictional documents (a leave policy, a project brief, a release checklist, a team directory and an access
 * guide) bundled under {@code resources/samples}, so a fresh install has something to search and ask about. They load only
 * into an empty library and go through the normal upload path (parsing, indexing, groups), so they can be removed like
 * any other document. Extension point: replace {@code samples/index.json} and its files with a company's own starter set.
 */
@Service
public class SampleLibrary {
  /** What the samples would add, and whether they can be loaded now. */
  public record Offer(int documents, boolean libraryEmpty) {}

  private static final String INDEX = "samples/index.json";

  private final IngestionService ingestion;
  private final JdbcClient jdbc;
  private final ObjectMapper mapper;

  public SampleLibrary(IngestionService ingestion, JdbcClient jdbc, ObjectMapper mapper) {
    this.ingestion = ingestion;
    this.jdbc = jdbc;
    this.mapper = mapper;
  }

  /** How many sample documents there are and whether the library is still empty. */
  public Offer offer() {
    return new Offer(entries().size(), empty());
  }

  /** Uploads every sample as {@code ownerId}; refused with {@code library-not-empty} once any document exists. */
  public List<UUID> load(long ownerId) {
    if (!empty()) throw new Rejected("library-not-empty");
    List<UUID> ids = new ArrayList<>();
    for (JsonNode entry : entries()) {
      String file = entry.path("file").asText();
      ids.add(ingestion.submitFile(entry.path("group").asText("kb-all"), entry.path("title").asText(null),
          entry.path("description").asText(""), true, file, entry.path("mime").asText(null), bytes("samples/" + file), ownerId,
          "[]"));
    }
    return ids;
  }

  private boolean empty() {
    return jdbc.sql("SELECT count(*) FROM documents").query(Long.class).single() == 0;
  }

  private List<JsonNode> entries() {
    try (InputStream in = new ClassPathResource(INDEX).getInputStream()) {
      List<JsonNode> out = new ArrayList<>();
      mapper.readTree(in).forEach(out::add);
      return out;
    } catch (IOException e) {
      throw new UncheckedIOException("Sample index unreadable", e);
    }
  }

  private static byte[] bytes(String path) {
    try (InputStream in = new ClassPathResource(path).getInputStream()) {
      return in.readAllBytes();
    } catch (IOException e) {
      throw new UncheckedIOException("Sample file unreadable", e);
    }
  }
}
