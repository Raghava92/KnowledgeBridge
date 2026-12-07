-- Optional local dense retrieval (EmbeddingGemma 2). Passages of completed items with their vectors (float32, little-endian).
CREATE TABLE semantic_passages (
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL CHECK (ord >= 0),
  group_id TEXT NOT NULL,
  revision_hash TEXT NOT NULL,      -- SHA-256 of the item's Markdown and title when embedded; a change re-embeds the item
  text TEXT NOT NULL,
  dim SMALLINT NOT NULL CHECK (dim IN (128, 256, 512, 768)),
  vector BYTEA NOT NULL,
  model TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, ord)
);
CREATE INDEX semantic_passages_group_idx ON semantic_passages(group_id);

INSERT INTO app_settings(key, value) VALUES ('semantic_enabled', 'false') ON CONFLICT (key) DO NOTHING;
