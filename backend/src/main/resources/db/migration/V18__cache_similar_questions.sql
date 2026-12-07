-- Reuse a saved answer for the same question asked in other words: each entry remembers its scope (everything except the
-- question) and the question's key terms. Rows stay disposable; old rows simply have no scope and match only exactly.
ALTER TABLE answer_cache ADD COLUMN scope TEXT;
ALTER TABLE answer_cache ADD COLUMN terms TEXT;
CREATE INDEX answer_cache_scope_idx ON answer_cache(scope) WHERE scope IS NOT NULL;
