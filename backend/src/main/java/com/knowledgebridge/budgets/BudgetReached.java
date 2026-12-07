package com.knowledgebridge.budgets;

/** A question refused because one of the asker's groups has used up its monthly AI spending limit. */
public class BudgetReached extends RuntimeException {
  private final String group;

  /** {@code group} is the group's display name, shown to the person so they know whom to ask. */
  public BudgetReached(String group) {
    super("group-budget-reached", null, false, false);
    this.group = group;
  }

  /** The display name of the group whose limit was reached. */
  public String group() {
    return group;
  }
}
