-- Pictures (read with OCR), spreadsheets and slide decks become knowledge like any other document.
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_type_check;
ALTER TABLE documents ADD CONSTRAINT documents_type_check
  CHECK (type IN ('note','text','pdf','docx','md','csv','json','vtt','srt','audio','video','image','xlsx','pptx'));

-- Regex search: a trigram index lets Postgres answer most regular expressions without reading every section. pg_trgm is a
-- trusted extension, but a database user without the right may not create it; search then still works, only slower.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN insufficient_privilege OR feature_not_supported OR undefined_file THEN
  RAISE NOTICE 'pg_trgm unavailable: regex search runs without a trigram index';
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS document_sections_page_trgm ON document_sections USING gin (page gin_trgm_ops)';
  END IF;
END
$$;
