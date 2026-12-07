-- S4: each synced source can go to its own access group; a source with no group of its own uses the plugin's group,
-- and a source with neither is not synced (default deny).
ALTER TABLE integrations ADD COLUMN source_groups JSONB NOT NULL DEFAULT '{}'::jsonb;

-- One plugin, two ways to connect: an API connection (a REST connector synced into knowledge) and an MCP connection
-- (a server whose tools the assistant may use). Both may be set up; exactly one is active. Built-in plugins (Slack,
-- GitHub, ...) have a row only once an administrator adds an MCP connection or switches the active one.
CREATE TABLE plugin_profiles (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  custom BOOLEAN NOT NULL DEFAULT TRUE,
  name TEXT CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 60),
  homepage TEXT CHECK (homepage IS NULL OR char_length(homepage) <= 500),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 300),
  api_connector TEXT,
  mcp_server TEXT,
  active TEXT NOT NULL DEFAULT 'api' CHECK (active IN ('api', 'mcp')),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
