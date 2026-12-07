-- Plugin health: when a rate-limited plugin may sync again, how many runs in a row failed, and the last fingerprint
-- seen per source (a source whose fingerprint is unchanged is not listed again).
ALTER TABLE integrations ADD COLUMN retry_after TIMESTAMPTZ;
ALTER TABLE integrations ADD COLUMN failure_streak INT NOT NULL DEFAULT 0;
ALTER TABLE integrations ADD COLUMN fingerprints JSONB NOT NULL DEFAULT '{}'::jsonb;

-- One row per plugin sync run, with what it did.
CREATE TABLE integration_runs (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  trigger TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  outcome TEXT,
  created INT NOT NULL DEFAULT 0,
  updated INT NOT NULL DEFAULT 0,
  unchanged INT NOT NULL DEFAULT 0,
  removed INT NOT NULL DEFAULT 0,
  skipped_sources INT NOT NULL DEFAULT 0,
  failed INT NOT NULL DEFAULT 0
);
CREATE INDEX integration_runs_provider_started ON integration_runs (provider, started_at DESC);

-- The sources and items one run could not read, with the provider's stable error code.
CREATE TABLE integration_run_failures (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES integration_runs(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  item TEXT,
  code TEXT NOT NULL
);
CREATE INDEX integration_run_failures_run ON integration_run_failures (run_id);
