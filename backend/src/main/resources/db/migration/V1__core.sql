CREATE TABLE users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('USER', 'ADMIN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE access_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE group_members (
  group_id TEXT NOT NULL REFERENCES access_groups(id),
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE documents (
  id UUID PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES access_groups(id),
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL CHECK (type IN ('note','text','pdf','docx','md','csv','json')),
  file_name TEXT,
  download_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  markdown TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending','processing','completed','failed')),
  error_code TEXT,
  revision INT NOT NULL DEFAULT 1,
  owner_id BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX documents_group_idx ON documents(group_id) WHERE deleted_at IS NULL;
CREATE TABLE document_files (
  document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  content BYTEA NOT NULL
);
CREATE TABLE usage_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id),
  kind TEXT NOT NULL,
  model TEXT,
  prompt_tokens INT,
  completion_tokens INT,
  latency_ms INT,
  outcome TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO access_groups(id, name) VALUES ('kb-all', 'Everyone'), ('kb-eng', 'Engineering');
