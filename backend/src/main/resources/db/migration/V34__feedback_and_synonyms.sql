-- Learning from use. People mark answers helpful or not and open citations; misses feed the evaluation gold set.
CREATE TABLE search_feedback (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 2000),
  kind TEXT NOT NULL CHECK (kind IN ('helpful', 'not_helpful', 'citation_open')),
  document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  comment TEXT CHECK (comment IS NULL OR length(comment) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX search_feedback_kind_idx ON search_feedback(kind, created_at DESC);

-- A company's own words: a term and what it means, searched as an extra wording ("PTO" -> "annual leave").
CREATE TABLE search_synonyms (
  term TEXT PRIMARY KEY CHECK (length(term) BETWEEN 2 AND 60),
  expansion TEXT NOT NULL CHECK (length(expansion) BETWEEN 2 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
