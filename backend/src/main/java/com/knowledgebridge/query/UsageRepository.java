package com.knowledgebridge.query;

import com.knowledgebridge.ai.Cost;
import com.knowledgebridge.models.ModelService;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class UsageRepository {
  private final JdbcClient jdbc;

  public UsageRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** One model call, with the model's name and the cost as known at that moment (later price changes never rewrite it). */
  public void recordCall(long userId, String kind, ModelService.Selected model, int promptTokens, int completionTokens,
      int cachedTokens, long latencyMs, String outcome, Cost cost) {
    recordCall(userId, kind, model, promptTokens, completionTokens, cachedTokens, 0, latencyMs, outcome, cost);
  }

  /** {@code totalTokens} is the provider's own total (0 when it gave none); it is kept because it can exceed input plus output. */
  public void recordCall(long userId, String kind, ModelService.Selected model, int promptTokens, int completionTokens,
      int cachedTokens, int totalTokens, long latencyMs, String outcome, Cost cost) {
    jdbc.sql("""
        INSERT INTO usage_events(user_id, kind, model, model_name, provider, prompt_tokens, completion_tokens, cached_tokens, total_tokens,
          latency_ms, outcome, cost_amount, cost_currency, cost_kind, cost_provenance, pricing_source,
          pricing_effective_at, cost_input, cost_output)
        VALUES (:u, :k, :m, :mn, :pv, :p, :c, :cached, :tt, :l, :o, :ca, :cc, :ck, :cp, :ps, CAST(:pe AS timestamptz), :ci, :co)""")
        .param("u", userId).param("k", kind).param("m", model == null ? null : model.id().toString())
        .param("mn", model == null ? null : model.name()).param("pv", model == null ? null : model.provider())
        .param("p", promptTokens).param("c", completionTokens).param("cached", cachedTokens).param("tt", totalTokens > 0 ? totalTokens : null).param("l", (int) latencyMs)
        .param("o", outcome).param("ca", cost == null ? null : java.math.BigDecimal.valueOf(cost.amount()))
        .param("cc", cost == null ? null : cost.currency()).param("ck", cost == null ? null : cost.kind())
        .param("cp", cost == null ? null : cost.provenance()).param("ps", cost == null ? null : cost.source())
        .param("pe", cost == null ? null : cost.effectiveAt())
        .param("ci", cost == null || cost.inputAmount() == null ? null : java.math.BigDecimal.valueOf(cost.inputAmount()))
        .param("co", cost == null || cost.outputAmount() == null ? null : java.math.BigDecimal.valueOf(cost.outputAmount()))
        .update();
  }

  public void record(long userId, String kind, String model, int promptTokens, int completionTokens,
      long latencyMs, String outcome) {
    jdbc.sql("""
        INSERT INTO usage_events(user_id, kind, model, prompt_tokens, completion_tokens, latency_ms, outcome)
        VALUES (:u, :k, :m, :p, :c, :l, :o)""")
        .param("u", userId).param("k", kind).param("m", model).param("p", promptTokens)
        .param("c", completionTokens).param("l", (int) latencyMs).param("o", outcome).update();
  }
}
