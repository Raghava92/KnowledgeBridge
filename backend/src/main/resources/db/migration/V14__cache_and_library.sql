-- Answers and search results computed once are reused for people with the same access. Rows are disposable:
-- clearing the table only makes the next questions do the real work.
CREATE TABLE answer_cache (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('answer', 'search')),
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  hits INT NOT NULL DEFAULT 0,
  last_hit_at TIMESTAMPTZ
);
CREATE INDEX answer_cache_expiry_idx ON answer_cache(expires_at);

-- A person's saved bookmarks (a question to ask again) and reusable prompts. Private to the owner.
CREATE TABLE library_items (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bookmark', 'prompt')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  mode TEXT CHECK (mode IN ('search', 'synthesis')),
  tone TEXT,
  model_id TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX library_items_owner_idx ON library_items(user_id, kind, created_at DESC);
