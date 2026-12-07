-- A frozen account cannot sign in by any method (password, e-mail or SMS code, passkey, authenticator, recovery) until an
-- administrator unfreezes it. "source" records how the person joined: added by an administrator, or through an allowed
-- e-mail domain on their first sign-in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS frozen BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_source_check;
ALTER TABLE users ADD CONSTRAINT users_source_check CHECK (source IN ('manual', 'domain'));
