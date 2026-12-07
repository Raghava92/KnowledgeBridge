package com.knowledgebridge.agents;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Agents for anyone signed in, acting with their own permissions; every approved action is audited. */
@RestController
@RequestMapping("/api/agents")
public class AgentController {
  /** A goal and, optionally, the model to plan with. */
  public record Start(String goal, String modelId) {}

  /** The person's decision on the paused call. */
  public record Decision(boolean approve) {}

  private final AgentRunner runner;
  private final AuditService audit;

  public AgentController(AgentRunner runner, AuditService audit) {
    this.runner = runner;
    this.audit = audit;
  }

  @GetMapping("/tools")
  List<Map<String, Object>> tools() {
    CurrentUser.require();
    return runner.tools();
  }

  @PostMapping("/runs")
  AgentRunner.Run start(@RequestBody Start start) {
    return runner.start(CurrentUser.require(), start.goal(), start.modelId());
  }

  @PostMapping("/runs/{id}/decision")
  AgentRunner.Run decide(@PathVariable String id, @RequestBody Decision decision) {
    KbPrincipal user = CurrentUser.require();
    AgentRunner.Run run = runner.decide(user, id, decision.approve());
    audit.record(user.id(), decision.approve() ? "agent.approve" : "agent.reject", id, null);
    return run;
  }
}
