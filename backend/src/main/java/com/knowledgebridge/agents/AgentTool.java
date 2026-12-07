package com.knowledgebridge.agents;

import com.knowledgebridge.auth.KbPrincipal;

/**
 * One action an agent may take. Tools run as the person who started the agent, with that person's permissions, so an
 * agent can never see or do more than they could. A tool that changes anything returns true from {@link #needsApproval}:
 * the run then pauses until the person approves that exact call.
 *
 * <p>Extension point: add a Spring bean implementing this interface (for example "create_ticket" calling a company's
 * service desk) and it joins the allowlist the model is shown. Keep inputs to the plain-text fields of {@link Call}.
 */
public interface AgentTool {
  /** The model's fields for one call; a tool reads only the ones it documents. */
  record Call(String query, String question, String assignee) {}

  /** Lower-case name the model uses, such as {@code search_knowledge}. */
  String name();

  /** One line for the model: what the tool does and which {@link Call} fields it reads. */
  String description();

  /** True when the tool creates, changes or sends anything; such calls wait for the person's approval. */
  boolean needsApproval();

  /** Runs the call for {@code user} and returns a short plain-text observation for the model. */
  String run(KbPrincipal user, Call call);
}
