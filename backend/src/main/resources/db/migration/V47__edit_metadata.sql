-- When folders and knowledge items last changed, kept by the database so every edit path records it.
ALTER TABLE knowledge_folders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- Existing folders start with their creation time (the new column was filled with the migration time).
UPDATE knowledge_folders SET updated_at = created_at WHERE updated_at IS DISTINCT FROM created_at;

-- A real edit (name, content, place, tags, access...) moves updated_at; index and hash bookkeeping does not.
CREATE OR REPLACE FUNCTION kb_touch_updated_at() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(NEW) - 'updated_at' - 'index_sections' - 'content_hash' - 'simhash' - 'external_sha')
     IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'index_sections' - 'content_hash' - 'simhash' - 'external_sha') THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS folders_touch_updated_at ON knowledge_folders;
CREATE TRIGGER folders_touch_updated_at BEFORE UPDATE ON knowledge_folders FOR EACH ROW EXECUTE FUNCTION kb_touch_updated_at();
DROP TRIGGER IF EXISTS documents_touch_updated_at ON documents;
CREATE TRIGGER documents_touch_updated_at BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION kb_touch_updated_at();
