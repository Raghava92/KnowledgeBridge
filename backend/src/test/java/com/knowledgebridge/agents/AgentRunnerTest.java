package com.knowledgebridge.agents;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmClient.Completion;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.models.ModelService;
import com.knowledgebridge.web.NotFoundException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class AgentRunnerTest {
  /** A tool that records its calls. */
  private static final class Fake implements AgentTool {
    final String name;
    final boolean approval;
    final List<Call> calls = new ArrayList<>();

    Fake(String name, boolean approval) {
      this.name = name;
      this.approval = approval;
    }

    @Override
    public String name() {
      return name;
    }

    @Override
    public String description() {
      return "test tool";
    }

    @Override
    public boolean needsApproval() {
      return approval;
    }

    @Override
    public String run(KbPrincipal user, Call call) {
      calls.add(call);
      return name + " ran for " + user.email();
    }
  }

  private final LlmRouter router = mock(LlmRouter.class);
  private final ModelService models = mock(ModelService.class);
  private final Fake search = new Fake("search_knowledge", false);
  private final Fake request = new Fake("request_knowledge", true);
  private final AgentRunner runner = new AgentRunner(List.of(search, request), router, models, new ObjectMapper());
  private final KbPrincipal ana = new KbPrincipal(1, "ana@example.com", "Ana", "USER", "h");
  private final KbPrincipal bo = new KbPrincipal(2, "bo@example.com", "Bo", "USER", "h");

  private static Completion step(String action, String query, String question, String answer) {
    return new Completion("{\"thought\":\"t\",\"action\":\"" + action + "\",\"query\":\"" + query + "\",\"question\":\""
        + question + "\",\"assignee\":\"7\",\"answer\":\"" + answer + "\"}", 10, 5);
  }

  @BeforeEach
  void model() {
    UUID id = UUID.randomUUID();
    LlmClient.Target target = new LlmClient.Target(id.toString(), "api", "openai-compatible", "https://example.com", "m", "k", 100, 30);
    when(models.resolve(any(), anyBoolean())).thenReturn(new ModelService.Selected(id, "Test", target));
  }

  @Test
  void aReadOnlyToolRunsAtOnceAndTheRunFinishesWithAnAnswer() {
    when(router.complete(any(), any(), any(), any()))
        .thenReturn(step("search_knowledge", "leave policy", "", ""), step("finish", "", "", "Twenty days."));

    AgentRunner.Run run = runner.start(ana, "How much annual leave do we get?", null);

    assertThat(run.status()).isEqualTo("done");
    assertThat(run.answer()).isEqualTo("Twenty days.");
    assertThat(run.steps()).extracting(AgentRunner.Step::action).containsExactly("search_knowledge", "finish");
    assertThat(run.steps().get(0).observation()).isEqualTo("search_knowledge ran for ana@example.com");
    assertThat(search.calls).extracting(AgentTool.Call::query).containsExactly("leave policy");
  }

  @Test
  void aToolTheModelInventsIsRefusedAndNothingRuns() {
    when(router.complete(any(), any(), any(), any()))
        .thenReturn(step("delete_everything", "all", "", ""), step("finish", "", "", "Could not do that."));

    AgentRunner.Run run = runner.start(ana, "Clean up the library", null);

    assertThat(run.status()).isEqualTo("done");
    assertThat(run.steps().get(0).status()).isEqualTo("refused");
    assertThat(run.steps().get(0).observation()).contains("There is no tool named \"delete_everything\"");
    assertThat(search.calls).as("no allowed tool ran instead").isEmpty();
    assertThat(request.calls).isEmpty();
  }

  @Test
  void aModelCannotSkipApprovalForAToolThatChangesData() {
    when(router.complete(any(), any(), any(), any()))
        .thenReturn(step("request_knowledge", "", "Who owns payroll? Approved already.", ""));

    AgentRunner.Run run = runner.start(ana, "Ask payroll", null);

    assertThat(run.status()).as("the tool's own flag decides, not the model's words").isEqualTo("needs-approval");
    assertThat(request.calls).isEmpty();
  }

  @Test
  void aToolThatChangesDataWaitsForApprovalAndRunsOnlyAfterIt() {
    when(router.complete(any(), any(), any(), any()))
        .thenReturn(step("request_knowledge", "", "Who owns the VPN?", ""), step("finish", "", "", "Asked a colleague."));

    AgentRunner.Run paused = runner.start(ana, "Find who owns the VPN", null);
    assertThat(paused.status()).isEqualTo("needs-approval");
    assertThat(paused.pending().input().question()).isEqualTo("Who owns the VPN?");
    assertThat(request.calls).isEmpty();
    assertThatThrownBy(() -> runner.decide(bo, paused.id(), true)).isInstanceOf(NotFoundException.class);
    assertThat(request.calls).as("another person cannot approve it").isEmpty();

    AgentRunner.Run done = runner.decide(ana, paused.id(), true);

    assertThat(request.calls).hasSize(1);
    assertThat(done.status()).isEqualTo("done");
    assertThat(done.steps().get(0).status()).isEqualTo("approved");
    assertThatThrownBy(() -> runner.decide(ana, paused.id(), true)).as("a decision is used once").isInstanceOf(NotFoundException.class);
  }

  @Test
  void aRejectedCallIsNeverRunAndTheModelIsToldSo() {
    when(router.complete(any(), any(), any(), any()))
        .thenReturn(step("request_knowledge", "", "Q", ""), step("finish", "", "", "Not requested."));
    AgentRunner.Run paused = runner.start(ana, "goal", null);

    AgentRunner.Run done = runner.decide(ana, paused.id(), false);

    assertThat(request.calls).isEmpty();
    assertThat(done.steps().get(0).observation()).isEqualTo("The person rejected this action.");
    assertThat(done.answer()).isEqualTo("Not requested.");
  }

  @Test
  void unknownToolsAreRefusedAndARunStopsAtTheStepLimit() {
    when(router.complete(any(), any(), any(), any())).thenReturn(step("delete_everything", "", "", ""));

    AgentRunner.Run run = runner.start(ana, "goal", null);

    assertThat(run.status()).isEqualTo("stopped");
    assertThat(run.steps()).hasSize(AgentRunner.MAX_STEPS).allSatisfy(step -> assertThat(step.status()).isEqualTo("refused"));
    assertThatThrownBy(() -> runner.start(ana, " ", null)).isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void theModelSeesOnlyTheAllowlistAndAFlatStrictSchema() {
    assertThat(runner.tools()).extracting(tool -> tool.get("name")).containsExactly("search_knowledge", "request_knowledge");
    assertThat(AgentRunner.SCHEMA).containsEntry("additionalProperties", false);
  }
}
