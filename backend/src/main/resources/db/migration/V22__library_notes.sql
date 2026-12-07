-- Notebook: a person's own notes (Markdown), and highlights/notes kept with a saved answer.
ALTER TABLE library_items DROP CONSTRAINT IF EXISTS library_items_kind_check;
ALTER TABLE library_items ADD CONSTRAINT library_items_kind_check CHECK (kind IN ('bookmark', 'prompt', 'note'));
ALTER TABLE library_items ADD COLUMN content TEXT;
ALTER TABLE library_items ADD COLUMN highlights JSONB;
