-- Phase 8: authenticator app (TOTP), passkeys (WebAuthn) and the short-lived flows that carry sign-in and sensitive changes.

-- One row per account, created on first use. totp_secret is AES-GCM ciphertext (SecretCipher), never plaintext.
CREATE TABLE user_security (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL DEFAULT 1,
  password_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  mfa TEXT NOT NULL DEFAULT 'off' CHECK (mfa IN ('off', 'totp', 'passkey')),
  totp_secret BYTEA,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  totp_last_step BIGINT NOT NULL DEFAULT 0,
  webauthn_handle BYTEA NOT NULL
);

-- Public keys only. credential_data is the serialized attested credential data (AAGUID, id, COSE public key).
CREATE TABLE passkeys (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id BYTEA NOT NULL UNIQUE,
  credential_data BYTEA NOT NULL,
  sign_count BIGINT NOT NULL DEFAULT 0,
  backup_eligible BOOLEAN NOT NULL,
  name TEXT NOT NULL,
  storage TEXT NOT NULL CHECK (storage IN ('synced', 'hardware')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX passkeys_user_idx ON passkeys(user_id);

-- Workspace rules about which passkey kinds may be registered. Single row.
CREATE TABLE security_policy (
  id INT PRIMARY KEY CHECK (id = 1),
  revision BIGINT NOT NULL DEFAULT 1,
  allow_synced BOOLEAN NOT NULL DEFAULT TRUE,
  allow_hardware BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO security_policy(id) VALUES (1);

-- A flow is one pending sign-in or sensitive change. user_id is NULL for a sign-in with an unknown e-mail address,
-- which keeps its responses identical to a real one. Rows are single use and expire.
CREATE TABLE security_flows (
  id TEXT PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  action TEXT NOT NULL,
  stage TEXT NOT NULL,
  command TEXT NOT NULL,
  challenge BYTEA,
  secret BYTEA,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX security_flows_expiry_idx ON security_flows(expires_at);
