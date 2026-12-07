-- Group metadata. kb-all is the system group every account can read.
ALTER TABLE access_groups ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE access_groups ADD COLUMN system BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE access_groups ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
UPDATE access_groups SET system = TRUE WHERE id = 'kb-all';

-- Tokens for groups created from the app (groups from local.properties keep using their configured token).
-- Encrypted with SecretCipher, never selected into an API response.
CREATE TABLE group_tokens (
  group_id TEXT PRIMARY KEY REFERENCES access_groups(id) ON DELETE CASCADE,
  token_enc BYTEA NOT NULL
);

-- Login failures per e-mail address, known or not, so responses never reveal whether an account exists.
CREATE TABLE login_attempts (
  email TEXT PRIMARY KEY,
  failures INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_failure TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users DROP COLUMN failed_logins;
ALTER TABLE users DROP COLUMN locked_until;
ALTER TABLE users ADD COLUMN last_login_at TIMESTAMPTZ;

-- Person/project/team tags entered on the knowledge form.
ALTER TABLE documents ADD COLUMN entities JSONB NOT NULL DEFAULT '[]'::jsonb;
