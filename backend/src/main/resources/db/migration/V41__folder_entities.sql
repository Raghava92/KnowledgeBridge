-- People, projects and teams a folder is about; every item in the folder (and its subfolders) carries them for search.
ALTER TABLE knowledge_folders ADD COLUMN entities JSONB NOT NULL DEFAULT '[]'::jsonb;
