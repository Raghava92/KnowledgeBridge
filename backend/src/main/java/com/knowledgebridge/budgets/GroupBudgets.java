package com.knowledgebridge.budgets;

import com.knowledgebridge.access.Rejected;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Monthly AI spending limits per group. A group's spend is the recorded cost of every answer its current members asked for
 * in the current UTC calendar month, in the limit's currency. Before a question is answered, every group the person
 * belongs to is checked; when any of them has reached its limit the question is refused with
 * {@link BudgetReached} and no model is called. Costs with no known price are not counted (they are never invented).
 *
 * <p>Extension point: a company that bills by department instead of group replaces the {@code SPENT} query with one over
 * its own cost centres; the refusal and the admin API stay the same.
 */
@Service
public class GroupBudgets {
  /** One group's limit and what it has spent so far this month. */
  public record Budget(String groupId, String groupName, BigDecimal monthlyLimit, String currency, BigDecimal spentThisMonth) {
    /** True when the group may not spend any more this month. */
    public boolean reached() {
      return spentThisMonth.compareTo(monthlyLimit) >= 0;
    }
  }

  private static final String SPENT = """
      COALESCE((SELECT SUM(u.cost_amount) FROM usage_events u
        WHERE u.user_id IN (SELECT m.user_id FROM group_members m WHERE m.group_id = b.group_id)
          AND u.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
          AND u.cost_currency = b.currency), 0)
      """;

  /** NUMERIC(14, 4) holds values below ten billion. */
  private static final BigDecimal MAX_LIMIT = new BigDecimal("10000000000");

  private final JdbcClient jdbc;

  public GroupBudgets(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Every group that has a limit, with this month's spend. */
  public List<Budget> list() {
    return jdbc.sql("SELECT b.group_id, g.name, b.monthly_limit, b.currency, " + SPENT + " AS spent "
            + "FROM group_budgets b JOIN access_groups g ON g.id = b.group_id ORDER BY g.name")
        .query((rs, i) -> new Budget(rs.getString(1), rs.getString(2), rs.getBigDecimal(3), rs.getString(4), rs.getBigDecimal(5)))
        .list();
  }

  /** The limits that apply to one person: those of every group they belong to. */
  public List<Budget> forUser(long userId) {
    return jdbc.sql("SELECT b.group_id, g.name, b.monthly_limit, b.currency, " + SPENT + " AS spent "
            + "FROM group_budgets b JOIN access_groups g ON g.id = b.group_id "
            + "WHERE b.group_id IN (SELECT group_id FROM group_members WHERE user_id = :user) ORDER BY g.name")
        .param("user", userId)
        .query((rs, i) -> new Budget(rs.getString(1), rs.getString(2), rs.getBigDecimal(3), rs.getString(4), rs.getBigDecimal(5)))
        .list();
  }

  /** Refuses the question when any of the person's groups has used up this month's limit. */
  public void requireWithin(long userId) {
    Optional<Budget> reached = forUser(userId).stream().filter(Budget::reached).findFirst();
    if (reached.isPresent()) throw new BudgetReached(reached.get().groupName());
  }

  /** Sets or replaces a group's monthly limit; {@code currency} is a three-letter code and defaults to USD. */
  public Budget set(String groupId, BigDecimal monthlyLimit, String currency) {
    if (monthlyLimit == null || monthlyLimit.signum() < 0 || monthlyLimit.compareTo(MAX_LIMIT) >= 0) {
      throw new Rejected("budget-limit-invalid");
    }
    BigDecimal limit = monthlyLimit.setScale(4, java.math.RoundingMode.HALF_UP);
    String code = currency == null || currency.isBlank() ? "USD" : currency.strip().toUpperCase(java.util.Locale.ROOT);
    if (!code.matches("[A-Z]{3}")) throw new Rejected("budget-currency-invalid");
    boolean group = jdbc.sql("SELECT count(*) FROM access_groups WHERE id = :id").param("id", groupId).query(Long.class).single() > 0;
    if (!group) throw new com.knowledgebridge.web.NotFoundException();
    jdbc.sql("""
        INSERT INTO group_budgets(group_id, monthly_limit, currency) VALUES (:id, :limit, :currency)
        ON CONFLICT (group_id) DO UPDATE SET monthly_limit = EXCLUDED.monthly_limit, currency = EXCLUDED.currency, updated_at = now()
        """).param("id", groupId).param("limit", limit).param("currency", code).update();
    return list().stream().filter(b -> b.groupId().equals(groupId)).findFirst().orElseThrow();
  }

  /** Removes a group's limit; true when there was one. */
  public boolean remove(String groupId) {
    return jdbc.sql("DELETE FROM group_budgets WHERE group_id = :id").param("id", groupId).update() > 0;
  }
}
