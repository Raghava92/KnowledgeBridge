-- Phase 9: Trash for people and groups, and workspaces (notes plus several files per knowledge item).

-- A trashed person cannot sign in and has no access; the row, memberships and content are kept so Restore is lossless.
-- The e-mail address stays reserved while the person is in Trash.
ALTER TABLE users ADD COLUMN deleted_at TIMESTAMPTZ;
CREATE INDEX users_deleted_idx ON users(deleted_at) WHERE deleted_at IS NOT NULL;

-- A trashed group grants nothing and is hidden everywhere; its GBrain source, token and documents are kept.
ALTER TABLE access_groups ADD COLUMN deleted_at TIMESTAMPTZ;

-- A workspace is an item with notes and any number of files. Single-file items made before this migration keep
-- working unchanged (document_files); they become workspaces the first time they are edited with the file editor.
ALTER TABLE documents ADD COLUMN workspace BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE documents ADD COLUMN notes TEXT NOT NULL DEFAULT '';

CREATE TABLE document_attachments (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  content BYTEA NOT NULL,
  markdown TEXT NOT NULL DEFAULT '',
  error_code TEXT,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX document_attachments_doc_idx ON document_attachments(document_id, position);
