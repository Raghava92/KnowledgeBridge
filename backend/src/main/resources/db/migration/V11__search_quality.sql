-- Phase 12: measuring and tuning search quality on the workspace's own knowledge.

-- Labelled questions. "answerable": at least one of the expected documents should be found near the top.
-- "unanswerable": nothing in the knowledge answers it, so a good threshold returns no evidence at all.
-- expected is a JSON array of document ids; it is kept even if a document is later deleted (the run reports it as missing).
CREATE TABLE eval_questions (
  id UUID PRIMARY KEY,
  question TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('answerable', 'unanswerable')),
  expected TEXT NOT NULL DEFAULT '[]',
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE eval_runs (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  min_score DOUBLE PRECISION NOT NULL,
  rerank BOOLEAN NOT NULL,
  questions INT NOT NULL DEFAULT 0,
  metrics TEXT,
  gate TEXT CHECK (gate IN ('pass', 'fail', 'no-baseline')),
  baseline BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled BOOLEAN NOT NULL DEFAULT FALSE,
  error TEXT,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX eval_runs_started_idx ON eval_runs(started_at DESC);

-- One row per question per run, with a copy of the question so history survives edits and deletions.
CREATE TABLE eval_results (
  run_id UUID NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
  position INT NOT NULL,
  question_id UUID,
  question TEXT NOT NULL,
  kind TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  first_rank INT,
  top_score DOUBLE PRECISION,
  expected_missing BOOLEAN NOT NULL DEFAULT FALSE,
  ranked TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (run_id, position)
);
