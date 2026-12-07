-- Addresses whose account was deleted for good. They can never join again through an allowed e-mail domain; only an
-- administrator who adds the person again (which removes the address from this list) restores access.
CREATE TABLE IF NOT EXISTS access_revoked (
  email TEXT PRIMARY KEY,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
