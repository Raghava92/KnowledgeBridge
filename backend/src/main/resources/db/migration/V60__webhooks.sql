-- Outgoing webhooks: an administrator's HTTPS endpoints that receive signed JSON events. The signing secret is stored as
-- SecretCipher ciphertext and shown once, when the webhook is created.
CREATE TABLE webhooks (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  url TEXT NOT NULL CHECK (length(url) <= 2000),
  secret BYTEA NOT NULL,
  events TEXT[] NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_status TEXT,
  last_delivered_at TIMESTAMPTZ,
  consecutive_failures INT NOT NULL DEFAULT 0
);
