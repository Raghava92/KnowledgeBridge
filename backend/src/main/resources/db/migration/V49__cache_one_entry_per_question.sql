-- One saved answer per question, however people word it. Each entry records the library version it was checked against
-- and a fingerprint of the quotes it rests on; other wordings that were verified to ask the same thing point at it.
ALTER TABLE answer_cache ADD COLUMN IF NOT EXISTS knowledge_version BIGINT;
ALTER TABLE answer_cache ADD COLUMN IF NOT EXISTS facts TEXT;
CREATE INDEX IF NOT EXISTS answer_cache_facts_idx ON answer_cache(scope, facts) WHERE facts IS NOT NULL;

CREATE TABLE IF NOT EXISTS answer_cache_alias (
  key TEXT PRIMARY KEY,
  entry_key TEXT NOT NULL REFERENCES answer_cache(key) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  terms TEXT,
  question TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS answer_cache_alias_entry_idx ON answer_cache_alias(entry_key);
CREATE INDEX IF NOT EXISTS answer_cache_alias_scope_idx ON answer_cache_alias(scope);

-- Rows saved before this version have no library version: their keys included the model, the tone and the library
-- version, so they can never be found again. They are disposable copies; the next questions do the real work once.
DELETE FROM answer_cache WHERE knowledge_version IS NULL;
