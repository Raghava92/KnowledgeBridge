-- How sensitive a document is. Restricted knowledge is answered only by a model run on this side; confidential knowledge
-- also by a provider the admin flagged as keeping nothing (models.zero_retention).
ALTER TABLE documents ADD COLUMN classification TEXT NOT NULL DEFAULT 'internal'
  CHECK (classification IN ('public', 'internal', 'confidential', 'restricted'));
ALTER TABLE models ADD COLUMN zero_retention BOOLEAN NOT NULL DEFAULT FALSE;

-- Each audit row carries the hash of the one before it, so a removed or edited row breaks the chain. Rows written before
-- this migration have no hash; the chain starts at the first one that does.
ALTER TABLE audit_log ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN hash TEXT;
