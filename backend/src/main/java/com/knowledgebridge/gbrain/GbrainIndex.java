package com.knowledgebridge.gbrain;

import tools.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
public class GbrainIndex implements SearchIndex {
  public static final String SLUG_PREFIX = "kb-";

  private final GbrainClient client;

  public GbrainIndex(GbrainClient client) {
    this.client = client;
  }

  public static String slug(String documentId) {
    return SLUG_PREFIX + documentId;
  }

  /** Replaces the whole page. The request id makes a retry of the same revision idempotent. */
  public void putPage(String group, String documentId, String markdown, UUID requestId) {
    JsonNode result = client.call(group, "put_page", Map.of(
        "slug", slug(documentId), "source_id", group, "content", markdown,
        "request_id", requestId.toString(), "content_origin", "tool_output", "force", true));
    if (!"committed".equals(result.path("state").asText(""))) {
      throw new GbrainException("write_not_committed", false);
    }
  }

  /** Section n (n of 1 or more) of an item is the page {@code <item id>-s<n>}; section 0 is the item id itself. */
  public static String sectionId(String documentId, int n) {
    return n == 0 ? documentId : documentId + SECTION + n;
  }

  /** Separator between an item id and its section number in a page id. */
  public static final String SECTION = "-s";
  /** A safety bound for the probe loop, above Sections.MAX_SECTIONS; a probe normally stops after one call. */
  static final int MAX_SECTION_PAGES = 1_000_000;

  /** Removes the item's page and every section page after it. */
  public void deletePage(String group, String documentId, UUID requestId) {
    deleteOne(group, documentId, requestId);
    deleteSectionsFrom(group, documentId, 1, requestId);
  }

  /** Removes the item's {@code count} known pages exactly, then probes once for anything older. */
  public void deletePage(String group, String documentId, int count, UUID requestId) {
    deleteOne(group, documentId, requestId);
    deleteSections(group, documentId, 1, count, requestId);
  }

  /**
   * Removes section pages {@code from} up to (not including) {@code known} without checking, then probes on from
   * {@code max(from, known)} until a page is missing, which normally costs one call.
   */
  public void deleteSections(String group, String documentId, int from, int known, UUID requestId) {
    for (int n = Math.max(1, from); n < known; n++) {
      deleteOne(group, sectionId(documentId, n), UUID.nameUUIDFromBytes((requestId + "-s" + n).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }
    deleteSectionsFrom(group, documentId, Math.max(Math.max(1, from), known), requestId);
  }

  /**
   * Removes section pages {@code from}, from+1, ... until one does not exist (sections are numbered without gaps), so a
   * re-index with fewer sections leaves nothing behind.
   */
  public void deleteSectionsFrom(String group, String documentId, int from, UUID requestId) {
    for (int n = Math.max(1, from); n <= MAX_SECTION_PAGES; n++) {
      UUID each = UUID.nameUUIDFromBytes((requestId + "-s" + n).getBytes(java.nio.charset.StandardCharsets.UTF_8));
      if (!deleteOne(group, sectionId(documentId, n), each)) return;
    }
  }

  private boolean deleteOne(String group, String pageId, UUID requestId) {
    try {
      client.call(group, "delete_page", Map.of(
          "slug", slug(pageId), "source_id", group, "request_id", requestId.toString(), "force", true));
      return true;
    } catch (GbrainException e) {
      if (!"page_not_found".equals(e.code())) throw e;
      return false;
    }
  }

  /** Hybrid (keyword + vector) search inside one source, without LLM query expansion. */
  public List<Passage> query(String group, String text, int limit) {
    JsonNode rows = client.call(group, "query", Map.of(
        "query", text, "source_id", group, "limit", limit, "expand", false));
    List<Passage> passages = new ArrayList<>();
    if (rows.isArray()) {
      for (JsonNode row : rows) {
        passages.add(new Passage(row.path("source_id").asText(group), row.path("slug").asText(),
            row.path("chunk_id").asLong(), row.path("chunk_text").asText(""), row.path("score").asDouble()));
      }
    }
    return passages;
  }
}
