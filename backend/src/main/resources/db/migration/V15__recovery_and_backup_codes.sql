-- One-time backup codes for complete account recovery. Only slow salted hashes are stored; the codes themselves are
-- shown once, when they are generated. Generating new codes or deleting them removes every old code.
CREATE TABLE backup_codes (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ
);
CREATE INDEX backup_codes_user_idx ON backup_codes(user_id);
