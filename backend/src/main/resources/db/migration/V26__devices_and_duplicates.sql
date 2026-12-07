-- One row per signed-in browser session, so a person can see where they are signed in and end any of them.
CREATE TABLE user_sessions (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX user_sessions_user ON user_sessions(user_id, created_at DESC);

-- Hash of the normalised text of a document: equal hashes mean the same text.
ALTER TABLE documents ADD COLUMN content_hash TEXT;
CREATE INDEX documents_content_hash ON documents(content_hash) WHERE content_hash IS NOT NULL AND deleted_at IS NULL;

-- A duplicate group an admin chose to keep as it is.
CREATE TABLE duplicate_ignores (
  content_hash TEXT PRIMARY KEY,
  ignored_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ignored_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
