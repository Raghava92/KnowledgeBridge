-- Priority A: recordings (audio and video) and ready transcripts (.vtt, .srt) are knowledge items.
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_type_check;
ALTER TABLE documents ADD CONSTRAINT documents_type_check
  CHECK (type IN ('note','text','pdf','docx','md','csv','json','vtt','srt','audio','video'));

CREATE TABLE media_assets (
  document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('audio', 'video')),
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL,
  storage_name TEXT,               -- file name inside kb.media.dir; NULL once the original is discarded
  duration_seconds INTEGER,
  progress SMALLINT NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  phase TEXT NOT NULL DEFAULT 'queued'
    CHECK (phase IN ('queued', 'extracting', 'transcribing', 'transcribed', 'failed', 'cancelled')),
  error_code TEXT,
  engine TEXT,
  language TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX media_assets_sha_idx ON media_assets(sha256);

-- Priority B: personal access tokens for machine clients (the MCP server). Only a SHA-256 of the token is stored.
CREATE TABLE api_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX api_tokens_user_idx ON api_tokens(user_id);

-- Priority B: outside MCP servers an administrator attached (KnowledgeBridge as an MCP client).
CREATE TABLE mcp_servers (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  url TEXT NOT NULL,
  auth_secret BYTEA,               -- AES-GCM ciphertext of the bearer token (SecretCipher), never returned
  group_ids JSONB NOT NULL DEFAULT '[]',
  allowed_tools JSONB NOT NULL DEFAULT '[]',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  protocol_version TEXT,
  last_error TEXT,
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Calls that change data wait here for a person's approval.
CREATE TABLE mcp_approvals (
  id UUID PRIMARY KEY,
  server_id BIGINT NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
  tool TEXT NOT NULL,
  arguments JSONB NOT NULL,
  requested_by BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'done', 'failed')),
  decided_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);

-- Priority B: REST/JSON connectors described by data, not code.
CREATE TABLE rest_connectors (
  name TEXT PRIMARY KEY CHECK (name ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  list_url TEXT NOT NULL,
  items_pointer TEXT NOT NULL DEFAULT '',
  id_field TEXT NOT NULL DEFAULT 'id',
  title_field TEXT NOT NULL DEFAULT 'title',
  text_field TEXT NOT NULL DEFAULT 'body',
  version_field TEXT NOT NULL DEFAULT 'updated_at',
  next_pointer TEXT NOT NULL DEFAULT '',
  auth_header TEXT NOT NULL DEFAULT 'Authorization',
  auth_secret BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_provider_check;
ALTER TABLE integrations ADD CONSTRAINT integrations_provider_check
  CHECK (provider IN ('teams', 'slack', 'github', 'confluence', 'drive', 'rest'));
