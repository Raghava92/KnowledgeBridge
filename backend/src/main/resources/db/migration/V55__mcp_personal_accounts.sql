-- A person's own account on a plugin's MCP server (for example their own Notion, GitHub or Hugging Face token). When set, the
-- server is called with it instead of the workspace's shared token, so the person sees only what their account can see.
CREATE TABLE mcp_account_tokens (
  server_id BIGINT NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  secret BYTEA NOT NULL,           -- AES-GCM ciphertext of the bearer token (SecretCipher), never returned
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, user_id)
);
