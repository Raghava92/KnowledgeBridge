-- Full-text search over titles and text for the paged library search (KnowledgeSearch). The text is capped at 200,000
-- characters so one very large document can never exceed the tsvector size limit and fail its insert.
CREATE INDEX IF NOT EXISTS documents_text_search ON documents
  USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || left(coalesce(markdown, ''), 200000)))
  WHERE deleted_at IS NULL;
