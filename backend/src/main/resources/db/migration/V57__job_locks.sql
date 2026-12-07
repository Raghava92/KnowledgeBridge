-- One row per scheduled job: a lease so that, with several servers on one database, only one runs the job at a time,
-- and the outcome of the last run for the operations page.
CREATE TABLE job_locks (
  name TEXT PRIMARY KEY,
  holder TEXT,
  locked_until TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_started_at TIMESTAMPTZ,
  last_finished_at TIMESTAMPTZ,
  last_result TEXT
);
