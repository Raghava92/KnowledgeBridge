-- Knowledge folders: admins group related items (a policy set, a project, an uploaded folder). A folder may sit inside
-- another; names are unique among siblings regardless of case. Deleting a folder deletes its subfolders and moves their
-- items back to the top level. The folder path is written into every indexed page so search can use it.
CREATE TABLE knowledge_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES knowledge_folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120 AND position('/' IN name) = 0),
  description TEXT CHECK (description IS NULL OR length(description) <= 500),
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE UNIQUE INDEX knowledge_folders_sibling_name
  ON knowledge_folders (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

ALTER TABLE documents ADD COLUMN folder_id UUID REFERENCES knowledge_folders(id) ON DELETE SET NULL;
CREATE INDEX documents_folder_idx ON documents (folder_id) WHERE folder_id IS NOT NULL;
