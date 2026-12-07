-- Phase 10: OAuth connections and content sync for plugins (GitHub first).

-- Where synced knowledge lands, whose connection feeds the sync, and the state of the last run.
-- If the group is deleted the plugin simply has no target any more.
ALTER TABLE integrations ADD COLUMN group_id TEXT REFERENCES access_groups(id) ON DELETE SET NULL;
ALTER TABLE integrations ADD COLUMN sync_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE integrations ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'idle' CHECK (sync_status IN ('idle', 'syncing', 'error'));
ALTER TABLE integrations ADD COLUMN last_attempt_at TIMESTAMPTZ;
ALTER TABLE integrations ADD COLUMN last_synced_at TIMESTAMPTZ;
ALTER TABLE integrations ADD COLUMN last_error TEXT;

-- One row per connected account. token is AES-GCM ciphertext (SecretCipher), never plaintext, never returned by the API.
CREATE TABLE integration_connections (
  provider TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token BYTEA NOT NULL,
  account_label TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, user_id)
);

-- Pending authorizations: single use, ten minutes, bound to the administrator who started them (PKCE verifier kept here).
CREATE TABLE integration_oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verifier TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Items mirrored from a plugin: where they came from and the upstream blob they were built from.
ALTER TABLE documents ADD COLUMN external_provider TEXT;
ALTER TABLE documents ADD COLUMN external_key TEXT;
ALTER TABLE documents ADD COLUMN external_sha TEXT;
CREATE UNIQUE INDEX documents_external_idx ON documents(external_provider, external_key) WHERE external_provider IS NOT NULL;
