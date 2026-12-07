-- A second, sparse keyword index over the stored section pages (PostgreSQL full text, GIN index). It catches exact
-- codes, IDs, names and rare terms that dense similarity can blur, and is fused with GBrain's results by rank.
ALTER TABLE document_sections ADD COLUMN search tsvector
  GENERATED ALWAYS AS (to_tsvector('english', left(page, 100000))) STORED;
CREATE INDEX document_sections_search_idx ON document_sections USING gin (search);
