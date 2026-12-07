-- Large knowledge bases. Each item's section pages are kept here as indexed, so a search can add the next section with
-- one primary-key read instead of re-splitting the whole item, and clean-up knows exactly how many pages to remove.
CREATE TABLE document_sections (
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL CHECK (ord >= 0),
  path TEXT NOT NULL DEFAULT '',
  locator TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL,
  PRIMARY KEY (document_id, ord)
);
ALTER TABLE documents ADD COLUMN index_sections INTEGER NOT NULL DEFAULT 1 CHECK (index_sections >= 1);

-- One number that changes whenever any item changes. The answer cache keys on it instead of hashing every row of
-- documents on every question (that scan grew with the library). A statement-level trigger: one update per statement.
CREATE TABLE knowledge_version (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  version BIGINT NOT NULL
);
INSERT INTO knowledge_version(id, version) VALUES (1, 0);

CREATE FUNCTION bump_knowledge_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE knowledge_version SET version = version + 1 WHERE id = 1;
  RETURN NULL;
END
$$;

CREATE TRIGGER documents_knowledge_version AFTER INSERT OR UPDATE OR DELETE ON documents
  FOR EACH STATEMENT EXECUTE FUNCTION bump_knowledge_version();
