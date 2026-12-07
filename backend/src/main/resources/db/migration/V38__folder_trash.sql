-- Deleting a folder moves it to Trash with everything inside: the folder and its subfolders are hidden (deleted_at),
-- each item inside is trashed and remembers which folder deletion took it (trashed_with_folder), so restoring the
-- folder brings back exactly those items. A trashed folder no longer blocks a new folder of the same name.
ALTER TABLE knowledge_folders ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE knowledge_folders ADD COLUMN trash_root UUID;
DROP INDEX knowledge_folders_sibling_name;
CREATE UNIQUE INDEX knowledge_folders_sibling_name
  ON knowledge_folders (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)))
  WHERE deleted_at IS NULL;
CREATE INDEX knowledge_folders_trash_idx ON knowledge_folders (trash_root) WHERE deleted_at IS NOT NULL;
ALTER TABLE documents ADD COLUMN trashed_with_folder UUID;
