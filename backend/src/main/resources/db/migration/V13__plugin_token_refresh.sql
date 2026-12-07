-- Slack, Confluence, Google Drive and Microsoft Teams issue short-lived access tokens with refresh tokens.
-- Both are stored encrypted (SecretCipher), like the access token; expires_at is when the access token stops working.
ALTER TABLE integration_connections ADD COLUMN refresh_token BYTEA;
ALTER TABLE integration_connections ADD COLUMN expires_at TIMESTAMPTZ;
