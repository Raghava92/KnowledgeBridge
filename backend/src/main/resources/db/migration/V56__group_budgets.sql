-- A monthly AI spending limit per group. Spend is the sum of usage_events.cost_amount for the group's current members in
-- the current UTC calendar month and the limit's currency. No row means no limit.
CREATE TABLE group_budgets (
  group_id TEXT PRIMARY KEY REFERENCES access_groups(id) ON DELETE CASCADE,
  monthly_limit NUMERIC(14, 4) NOT NULL CHECK (monthly_limit >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The budget check sums one month of a few people's usage on every question.
CREATE INDEX IF NOT EXISTS usage_events_user_created ON usage_events(user_id, created_at);
