-- Mail plugins.
ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_provider_check;
ALTER TABLE integrations ADD CONSTRAINT integrations_provider_check
  CHECK (provider IN ('teams', 'slack', 'github', 'confluence', 'drive', 'rest', 'gmail', 'outlook'));

-- A chat account (Slack user, Teams user) linked to one KnowledgeBridge person; answers use that person's permissions.
CREATE TABLE bridge_links (
  provider TEXT NOT NULL CHECK (provider IN ('slack', 'teams')),
  external_id TEXT NOT NULL CHECK (length(external_id) BETWEEN 1 AND 200),
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, external_id),
  UNIQUE (provider, user_id)
);

-- One-time codes a chat account shows, typed by the signed-in person to prove both sides. Only a hash is stored.
CREATE TABLE bridge_link_codes (
  code_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('slack', 'teams')),
  external_id TEXT NOT NULL,
  display_name TEXT,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Where a person wants notifications mirrored. The Teams Workflows URL is a credential, stored encrypted.
CREATE TABLE bridge_settings (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mirror_slack BOOLEAN NOT NULL DEFAULT TRUE,
  teams_workflow_url BYTEA,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Each notification is mirrored at most once per channel.
CREATE TABLE bridge_deliveries (
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('slack', 'teams')),
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, channel)
);
