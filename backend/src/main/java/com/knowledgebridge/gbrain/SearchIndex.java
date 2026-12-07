package com.knowledgebridge.gbrain;

import java.util.List;
import java.util.UUID;

/**
 * The search engine behind retrieval: one index per access group, holding one page per knowledge item section.
 * PostgreSQL stays the source of truth, so any implementation can be filled from scratch with Access › System › Re-index.
 *
 * <p>{@link GbrainIndex} is the implementation in use. To run on another engine (OpenSearch, Elasticsearch, pgvector, a
 * managed vector store), add a {@code @Primary @Component} that implements this interface; ingestion, retrieval and
 * re-indexing use it with no other change. Contract every implementation keeps:
 * <ul>
 *   <li>a group never returns another group's pages (permissions are enforced by querying only the asker's groups);</li>
 *   <li>writes with the same {@code requestId} are idempotent, so a retried job does not duplicate a page;</li>
 *   <li>a missing page on delete is not an error;</li>
 *   <li>{@link #query} returns the best passages first, each with the page slug {@code kb-<item id>[-s<n>]}.</li>
 * </ul>
 */
public interface SearchIndex {
  /** Stores or replaces the page of one item section in a group. */
  void putPage(String group, String documentId, String markdown, UUID requestId);

  /** Removes the item's page and every section page after it. */
  void deletePage(String group, String documentId, UUID requestId);

  /** Removes the item's {@code count} known pages, then anything older beyond them. */
  void deletePage(String group, String documentId, int count, UUID requestId);

  /** Removes section pages from {@code from} up to {@code known}, then any later ones that still exist. */
  void deleteSections(String group, String documentId, int from, int known, UUID requestId);

  /** Removes section pages {@code from}, {@code from + 1}, ... until one does not exist. */
  void deleteSectionsFrom(String group, String documentId, int from, UUID requestId);

  /** The best passages for the text inside one group, at most {@code limit}. */
  List<Passage> query(String group, String text, int limit);
}
