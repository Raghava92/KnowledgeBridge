package com.knowledgebridge.agents;

import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.query.RetrievalService;
import java.util.List;
import org.springframework.stereotype.Component;

/** Read-only: searches the library the person may read and returns the best passages with their titles. */
@Component
public class SearchKnowledgeTool implements AgentTool {
  private static final int HITS = 5;
  private static final int PASSAGE_CHARS = 600;

  private final RetrievalService retrieval;

  public SearchKnowledgeTool(RetrievalService retrieval) {
    this.retrieval = retrieval;
  }

  @Override
  public String name() {
    return "search_knowledge";
  }

  @Override
  public String description() {
    return "Searches the company knowledge the person may read. Reads: query (the words to search for).";
  }

  @Override
  public boolean needsApproval() {
    return false;
  }

  @Override
  public String run(KbPrincipal user, Call call) {
    String query = call.query() == null ? "" : call.query().strip();
    if (query.isEmpty()) return "No query given.";
    List<RetrievalService.Hit> hits = retrieval.search(user, query);
    if (hits.isEmpty()) return "Nothing found for: " + query;
    StringBuilder out = new StringBuilder();
    for (RetrievalService.Hit hit : hits.subList(0, Math.min(HITS, hits.size()))) {
      String text = hit.passages().isEmpty() ? "" : hit.passages().get(0).text();
      out.append("- ").append(hit.document().title()).append(": ")
          .append(text.length() > PASSAGE_CHARS ? text.substring(0, PASSAGE_CHARS) + "…" : text).append('\n');
    }
    return out.toString().strip();
  }
}
