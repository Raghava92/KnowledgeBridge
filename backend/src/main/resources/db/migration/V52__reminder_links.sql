-- A reminder can open several things (chats, notes, knowledge, plugins, pages): each as {"to": in-app path, "title": name}.
-- The single note, chat and link columns stay for older reminders and keep the first of each kind.
ALTER TABLE reminders ADD COLUMN links JSONB NOT NULL DEFAULT '[]'::jsonb;
