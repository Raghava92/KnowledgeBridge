package com.knowledgebridge.agents;

import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.productivity.ProductivityService;
import org.springframework.stereotype.Component;

/** Changes data, so it always waits for approval: asks a colleague to write down knowledge the library lacks. */
@Component
public class RequestKnowledgeTool implements AgentTool {
  private final ProductivityService productivity;

  public RequestKnowledgeTool(ProductivityService productivity) {
    this.productivity = productivity;
  }

  @Override
  public String name() {
    return "request_knowledge";
  }

  @Override
  public String description() {
    return "Asks a colleague to document missing knowledge. Reads: question (what is missing), assignee (their person id).";
  }

  @Override
  public boolean needsApproval() {
    return true;
  }

  @Override
  public String run(KbPrincipal user, Call call) {
    if (call.question() == null || call.question().isBlank()) return "No question given.";
    var request = productivity.createRequest(user, call.question(), "Requested during an agent run", call.assignee());
    return "Knowledge request created (" + request.id() + ").";
  }
}
