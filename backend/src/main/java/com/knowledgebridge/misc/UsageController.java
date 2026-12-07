package com.knowledgebridge.misc;

import com.knowledgebridge.web.AppSettings;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.web.NotFoundException;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Usage from usage_events: counts, measured provider tokens, latency and cost. A cost is shown only when it is known:
 * the provider's own charge (measured) or tokens times the model's configured rates (estimated). Requests with
 * neither carry no cost and are never priced by guesswork. Amounts in different currencies are never added together.
 */
@RestController
@RequestMapping("/api")
public class UsageController {
  private static final int LIMIT = 1000;
  private static final String EVENTS = """
      SELECT e.id, e.user_id, u.display_name, e.kind, e.model, COALESCE(m.name, e.model_name) AS model_name,
             COALESCE(e.provider, m.provider) AS provider, COALESCE(m.hosting, 'api') AS hosting,
             e.prompt_tokens, e.completion_tokens, e.cached_tokens, e.total_tokens, e.latency_ms, e.outcome, e.created_at,
             e.cost_amount, e.cost_currency, e.cost_kind, e.cost_provenance, e.pricing_source, e.pricing_effective_at,
             e.cost_input, e.cost_output, (e.model IS NOT NULL) AS has_model
        FROM usage_events e LEFT JOIN users u ON u.id = e.user_id
        LEFT JOIN models m ON m.id::text = e.model""";

  public record Cost(double amount, String currency, String kind, String provenance, String pricingSource,
      String pricingEffectiveAt, Double inputAmount, Double outputAmount) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Request(String requestId, String occurredAt, String operation, String userId, String userName,
      String modelId, String modelName, String provider, String execution, String status, Long inputTokens,
      Long outputTokens, Long totalTokens, Long cachedTokens, Long latencyMs, Cost cost) {}

  public record Person(String id, String name) {}

  private final JdbcClient jdbc;
  private final AccessService access;

  public UsageController(JdbcClient jdbc, AccessService access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  private static Double number(BigDecimal value) {
    return value == null ? null : value.doubleValue();
  }

  /** App setting: when an admin last started analytics afresh; requests before it are kept but no longer counted. */
  static final String SINCE = "analytics_since";

  private java.time.Instant since() {
    return AppSettings.get(jdbc, SINCE)
        .map(value -> {
          try {
            return java.time.Instant.parse(value);
          } catch (java.time.format.DateTimeParseException e) {
            return null;
          }
        }).orElse(null);
  }

  /** Requests newest first; {@code history} also counts those recorded before analytics was last cleared. */
  private List<Request> requests(Long userId, boolean history) {
    java.time.Instant since = history ? null : since();
    List<String> conditions = new ArrayList<>();
    if (userId != null) conditions.add("e.user_id = :u");
    if (since != null) conditions.add("e.created_at >= :since");
    String where = conditions.isEmpty() ? "" : " WHERE " + String.join(" AND ", conditions);
    var statement = jdbc.sql(EVENTS + where + " ORDER BY e.created_at DESC, e.id DESC LIMIT " + (LIMIT + 1));
    if (userId != null) statement = statement.param("u", userId);
    if (since != null) statement = statement.param("since", java.sql.Timestamp.from(since));
    return statement.query((rs, i) -> {
      long prompt = rs.getLong("prompt_tokens");
      long completion = rs.getLong("completion_tokens");
      boolean measured = prompt > 0 || completion > 0; // only a real model call reports tokens
      long providerTotal = rs.getLong("total_tokens"); // the provider's own total, which can exceed input + output (hidden reasoning)
      long total = rs.wasNull() ? prompt + completion : Math.max(providerTotal, prompt + completion);
      long cachedValue = rs.getLong("cached_tokens");
      Long cached = rs.wasNull() || !measured ? null : Math.min(cachedValue, prompt);
      String hosting = rs.getString("hosting");
      boolean hasModel = rs.getBoolean("has_model");
      long latencyValue = rs.getLong("latency_ms");
      Long latency = rs.wasNull() ? null : latencyValue;
      BigDecimal amount = rs.getBigDecimal("cost_amount");
      OffsetDateTime effective = rs.getObject("pricing_effective_at", OffsetDateTime.class);
      Cost cost = amount == null ? null : new Cost(amount.doubleValue(), rs.getString("cost_currency"), rs.getString("cost_kind"),
          rs.getString("cost_provenance"), rs.getString("pricing_source"), effective == null ? null : effective.toInstant().toString(),
          number(rs.getBigDecimal("cost_input")), number(rs.getBigDecimal("cost_output")));
      return new Request("evt-" + rs.getLong("id"), rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(),
          rs.getString("kind"), Long.toString(rs.getLong("user_id")), rs.getString("display_name"), rs.getString("model"),
          rs.getString("model_name"), rs.getString("provider"),
          !hasModel ? "unknown" : "local".equals(hosting) ? "local" : "provider",
          "unavailable".equals(rs.getString("outcome")) ? "failed" : "completed",
          measured ? prompt : null, measured ? completion : null, measured ? total : null, cached, latency, cost);
    }).list();
  }

  private Map<String, Object> report(Long userId, boolean history) {
    List<Request> all = requests(userId, history);
    boolean truncated = all.size() > LIMIT;
    List<Request> shown = truncated ? all.subList(0, LIMIT) : all;
    Map<String, long[]> counts = new LinkedHashMap<>();
    Map<String, Map<String, Double>> money = new LinkedHashMap<>();
    for (Request r : shown) {
      long[] v = counts.computeIfAbsent(r.operation(), k -> new long[2]);
      v[0]++;
      v[1] += r.totalTokens() == null ? 0 : r.totalTokens();
      if (r.cost() != null) money.computeIfAbsent(r.operation(), k -> new LinkedHashMap<>()).merge(r.cost().currency(), r.cost().amount(), Double::sum);
    }
    List<Map<String, Object>> rows = new ArrayList<>();
    counts.forEach((kind, v) -> {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("operation", kind);
      row.put("count", (int) v[0]);
      row.put("estimatedTokens", v[1] > 0 ? v[1] : null);
      // A row carries a cost only when every priced request used one currency.
      Map<String, Double> byCurrency = money.get(kind);
      if (byCurrency != null && byCurrency.size() == 1) {
        var only = byCurrency.entrySet().iterator().next();
        row.put("estimatedCost", Map.of("amount", only.getValue(), "currency", only.getKey()));
      } else {
        row.put("estimatedCost", null);
      }
      rows.add(row);
    });
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("rows", rows);
    out.put("requests", shown.stream().map(UsageController::forReport).toList());
    out.put("generatedAt", OffsetDateTime.now().toInstant().toString());
    out.put("truncated", truncated);
    java.time.Instant since = since();
    if (since != null) out.put("since", since.toString());
    if (history) out.put("history", true);
    out.put("description", "Requests recorded by this server. Tokens and latency are measured. Cost is the provider's own charge when reported, otherwise tokens times the model's configured rates; requests without either show no cost.");
    return out;
  }

  /** The report schema allows model/provider names and omits the personal-only shape. */
  private static Map<String, Object> forReport(Request r) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("requestId", r.requestId());
    m.put("occurredAt", r.occurredAt());
    m.put("operation", r.operation());
    m.put("userId", r.userId());
    if (r.userName() != null) m.put("userName", r.userName());
    m.put("modelId", r.modelId());
    m.put("modelName", r.modelName());
    m.put("provider", r.provider());
    m.put("execution", r.execution());
    m.put("status", r.status());
    m.put("inputTokens", r.inputTokens());
    m.put("outputTokens", r.outputTokens());
    m.put("totalTokens", r.totalTokens());
    m.put("cachedInputTokens", r.cachedTokens());
    m.put("latencyMs", r.latencyMs());
    if (r.cost() == null) {
      m.put("cost", null);
    } else {
      Map<String, Object> c = new LinkedHashMap<>();
      c.put("amount", r.cost().amount());
      c.put("currency", r.cost().currency());
      c.put("kind", r.cost().kind());
      if (r.cost().provenance() != null) c.put("provenance", r.cost().provenance());
      if (r.cost().pricingSource() != null) c.put("pricingSource", r.cost().pricingSource());
      if (r.cost().pricingEffectiveAt() != null) c.put("pricingEffectiveAt", r.cost().pricingEffectiveAt());
      c.put("inputAmount", r.cost().inputAmount());
      c.put("outputAmount", r.cost().outputAmount());
      m.put("cost", c);
    }
    return m;
  }

  private Map<String, Object> personal(long ownerId) {
    List<Request> all = requests(ownerId, false);
    boolean truncated = all.size() > LIMIT;
    List<Map<String, Object>> rows = new ArrayList<>();
    for (Request r : truncated ? all.subList(0, LIMIT) : all) {
      Map<String, Object> m = new LinkedHashMap<>();
      m.put("requestId", r.requestId());
      m.put("occurredAt", r.occurredAt());
      m.put("operation", r.operation());
      m.put("modelId", r.modelId());
      m.put("modelName", r.modelName());
      m.put("inputTokens", r.inputTokens());
      m.put("outputTokens", r.outputTokens());
      m.put("totalTokens", r.totalTokens());
      rows.add(m);
    }
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("ownerId", Long.toString(ownerId));
    out.put("generatedAt", OffsetDateTime.now().toInstant().toString());
    out.put("truncated", truncated);
    out.put("requests", rows);
    return out;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  private static long id(String raw) {
    try {
      return Long.parseLong(raw);
    } catch (NumberFormatException e) {
      throw new NotFoundException();
    }
  }

  /** The workspace report since analytics was last cleared, or with {@code history=true} everything ever recorded. */
  @GetMapping("/usage")
  Map<String, Object> usage(@org.springframework.web.bind.annotation.RequestParam(defaultValue = "false") boolean history) {
    admin();
    return report(null, history);
  }

  /**
   * Starts analytics afresh: everything recorded so far stops counting from now on. Nothing is deleted (costs stay
   * auditable and the data-retention job removes old rows on its own schedule); DELETE goes back to the full history.
   */
  @org.springframework.web.bind.annotation.PostMapping("/usage/reset")
  Map<String, Object> reset() {
    admin();
    String now = java.time.Instant.now().toString();
    AppSettings.put(jdbc, SINCE, now);
    return Map.of("since", now);
  }

  /** Counts the whole recorded history again. */
  @org.springframework.web.bind.annotation.DeleteMapping("/usage/reset")
  Map<String, Object> undoReset() {
    admin();
    AppSettings.remove(jdbc, SINCE);
    return Map.of();
  }

  @GetMapping("/usage/self")
  Map<String, Object> self() {
    return personal(CurrentUser.require().id());
  }

  @GetMapping("/usage/employees")
  List<Person> employees() {
    admin();
    return jdbc.sql("SELECT id, display_name FROM users WHERE deleted_at IS NULL ORDER BY display_name, id")
        .query((rs, i) -> new Person(Long.toString(rs.getLong(1)), rs.getString(2))).list();
  }

  @GetMapping("/usage/employees/{id}")
  Map<String, Object> employee(@PathVariable String id) {
    admin();
    long target = id(id);
    if (jdbc.sql("SELECT count(*) FROM users WHERE id = :i").param("i", target).query(Long.class).single() == 0) throw new NotFoundException();
    return personal(target);
  }

  @GetMapping("/usage/employees/{id}/costs")
  Map<String, Object> employeeCosts(@PathVariable String id) {
    admin();
    long target = id(id);
    if (jdbc.sql("SELECT count(*) FROM users WHERE id = :i").param("i", target).query(Long.class).single() == 0) throw new NotFoundException();
    return report(target, false);
  }
}
