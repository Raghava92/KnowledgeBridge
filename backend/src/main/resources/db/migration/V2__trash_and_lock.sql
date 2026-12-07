-- deleted_at doubles as trashed_at: every read already filters deleted_at IS NULL.
ALTER TABLE documents ADD COLUMN locked BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX documents_trash_idx ON documents(deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_settings(key, value) VALUES ('trash_retention_days', '30');
