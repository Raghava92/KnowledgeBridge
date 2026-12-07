-- Answer-issue reports raised by users and reviewed by administrators.
-- The question and response are stored exactly as the reporter sent them (needed to review the issue).
CREATE TABLE chat_reports (
  id UUID PRIMARY KEY,
  turn_id TEXT NOT NULL,
  request_id TEXT,
  model_id TEXT,
  category TEXT NOT NULL CHECK (category IN ('incorrect-answer', 'unsupported-citation', 'outdated-information', 'other')),
  question TEXT,
  response TEXT,
  comment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'confirmed', 'resolved', 'dismissed')),
  resolution TEXT,
  submitted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  submitted_by_name TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX chat_reports_submitter_idx ON chat_reports(submitted_by, submitted_at DESC);
CREATE INDEX chat_reports_status_idx ON chat_reports(status, submitted_at DESC);

-- Cost is captured when a request is made, so later price changes never rewrite history.
ALTER TABLE usage_events ADD COLUMN model_name TEXT;
ALTER TABLE usage_events ADD COLUMN provider TEXT;
ALTER TABLE usage_events ADD COLUMN cached_tokens INT;
ALTER TABLE usage_events ADD COLUMN cost_amount NUMERIC(20, 10);
ALTER TABLE usage_events ADD COLUMN cost_currency TEXT;
ALTER TABLE usage_events ADD COLUMN cost_kind TEXT CHECK (cost_kind IN ('measured', 'estimated'));
ALTER TABLE usage_events ADD COLUMN cost_provenance TEXT CHECK (cost_provenance IN ('provider-receipt', 'official-rate-card', 'illustrative'));
ALTER TABLE usage_events ADD COLUMN pricing_source TEXT;
ALTER TABLE usage_events ADD COLUMN pricing_effective_at TIMESTAMPTZ;
ALTER TABLE usage_events ADD COLUMN cost_input NUMERIC(20, 10);
ALTER TABLE usage_events ADD COLUMN cost_output NUMERIC(20, 10);

-- Latest comparison of a model's configured rates with the provider's public price list.
CREATE TABLE pricing_checks (
  model_id UUID PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL CHECK (status IN ('matched', 'changed', 'unavailable')),
  message TEXT NOT NULL,
  detected JSONB
);
